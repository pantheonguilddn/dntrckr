import { jsonResponse } from '../_utils/auth.js';
import { loadCommunityDirectory, findConfirmedMemberByDiscordId } from '../_utils/community.js';

const POST_CATEGORIES = new Set(['achievement','raid','announcement','party','general']);
const MAX_TITLE = 100;
const MAX_BODY = 2200;
const MAX_IMAGE_DATA = 360000; // existing compressed JPEG/PNG/WebP allowance (~270 KB)
const MAX_GIF_BYTES = 8 * 1024 * 1024; // GIFs travel as binary multipart files and are stored in small D1 BLOB chunks
const GIF_BINARY_CHUNK_PREFIX = '__PANTHEON_GIF_BINARY_CHUNKS_V2__:';
const GIF_LEGACY_CHUNK_PREFIX = '__PANTHEON_GIF_CHUNKS_V1__:';
const GIF_CHUNK_BYTES = 256 * 1024;
const GIF_CHUNK_CHARS = 240000; // legacy r54 JSON/base64 compatibility
const WINDOW_MS = 10 * 60 * 1000;
let forumSchemaPromise = null;

async function ensureForumSchema(env) {
  if (!forumSchemaPromise) {
    const db = env.PANTHEON_DB;
    forumSchemaPromise = db.batch([
      db.prepare(`CREATE TABLE IF NOT EXISTS guild_forum_posts (
        id TEXT PRIMARY KEY,
        author_discord_id TEXT NOT NULL,
        author_member_id TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'general',
        title TEXT NOT NULL,
        body TEXT NOT NULL DEFAULT '',
        image_data TEXT NOT NULL DEFAULT '',
        image_mime TEXT NOT NULL DEFAULT '',
        comments_count INTEGER NOT NULL DEFAULT 0,
        is_pinned INTEGER NOT NULL DEFAULT 0,
        is_deleted INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      )`),
      db.prepare('CREATE INDEX IF NOT EXISTS idx_guild_forum_posts_recent ON guild_forum_posts(is_deleted, is_pinned DESC, created_at DESC)'),
      db.prepare('CREATE INDEX IF NOT EXISTS idx_guild_forum_posts_category_recent ON guild_forum_posts(category, is_deleted, is_pinned DESC, created_at DESC)'),
      db.prepare('CREATE INDEX IF NOT EXISTS idx_guild_forum_posts_author ON guild_forum_posts(author_discord_id, created_at DESC)'),
      db.prepare(`CREATE TABLE IF NOT EXISTS guild_forum_comments (
        id TEXT PRIMARY KEY,
        post_id TEXT NOT NULL,
        author_discord_id TEXT NOT NULL,
        author_member_id TEXT NOT NULL,
        parent_comment_id TEXT NOT NULL DEFAULT '',
        body TEXT NOT NULL,
        image_data TEXT NOT NULL DEFAULT '',
        image_mime TEXT NOT NULL DEFAULT '',
        created_at INTEGER NOT NULL,
        is_deleted INTEGER NOT NULL DEFAULT 0
      )`),
      db.prepare('CREATE INDEX IF NOT EXISTS idx_guild_forum_comments_post ON guild_forum_comments(post_id, created_at)'),
      db.prepare('CREATE INDEX IF NOT EXISTS idx_guild_forum_comments_author ON guild_forum_comments(author_discord_id, created_at DESC)'),
      db.prepare(`CREATE TABLE IF NOT EXISTS guild_forum_attachment_chunks (
        attachment_kind TEXT NOT NULL CHECK (attachment_kind IN ('post','comment')),
        attachment_id TEXT NOT NULL,
        chunk_index INTEGER NOT NULL,
        chunk_data BLOB NOT NULL,
        PRIMARY KEY (attachment_kind, attachment_id, chunk_index)
      )`),
      db.prepare('CREATE INDEX IF NOT EXISTS idx_guild_forum_attachment_chunks_lookup ON guild_forum_attachment_chunks(attachment_kind, attachment_id, chunk_index)')
    ]).then(async () => {
      // Additive compatibility migration for installations created before reply photos.
      // Existing replies are preserved with empty image fields.
      const addColumnIfMissing = async (columnName, definition) => {
        const info = await db.prepare('PRAGMA table_info(guild_forum_comments)').all();
        const columns = new Set((info.results || []).map(column => String(column.name || '')));
        if (columns.has(columnName)) return;
        try { await db.prepare(`ALTER TABLE guild_forum_comments ADD COLUMN ${columnName} ${definition}`).run(); }
        catch (error) {
          // Two isolates may initialize simultaneously; tolerate only the duplicate-column race.
          const detail = `${String(error?.message || '')} ${String(error?.cause?.message || '')}`;
          if (!/duplicate column name/i.test(detail)) throw error;
        }
      };
      await addColumnIfMissing('image_data', "TEXT NOT NULL DEFAULT ''");
      await addColumnIfMissing('image_mime', "TEXT NOT NULL DEFAULT ''");
      return true;
    }).catch(error => { forumSchemaPromise = null; throw error; });
  }
  return forumSchemaPromise;
}

async function getActor(env, session) {
  const discordId = String(session?.discordId || '').trim();
  if (!discordId) return { error:'Authentication required.', status:401 };
  const { members } = await loadCommunityDirectory(env);
  const member = findConfirmedMemberByDiscordId(members, discordId);
  if (!member) return { error:'Your Discord account is not linked to one unique Pantheon member profile.', status:409 };
  const enabled = await env.PANTHEON_DB.prepare('SELECT role, enabled FROM allowed_users WHERE discord_id = ? LIMIT 1').bind(discordId).first();
  if (!enabled || Number(enabled.enabled) !== 1) return { error:'Your Pantheon account is not enabled.', status:403 };
  return { discordId, member, members, role:String(enabled.role || 'member') };
}


function parseForumAttachmentDataUrl(value, label) {
  const dataUrl = String(value || '');
  if (!dataUrl) return { data:'', mime:'', chunks:[], error:'' };
  const match = dataUrl.match(/^data:(image\/(?:jpeg|png|webp|gif));base64,([A-Za-z0-9+/=]+)$/);
  if (!match) return { error:`${label} must be JPEG, PNG, WebP, or GIF.` };
  const mime = match[1];
  const encoded = match[2];
  if (mime === 'image/gif') {
    const padding = encoded.endsWith('==') ? 2 : encoded.endsWith('=') ? 1 : 0;
    const byteLength = Math.floor(encoded.length * 3 / 4) - padding;
    if (byteLength > MAX_GIF_BYTES) return { error:`${label} GIFs must be 8 MiB or smaller.`, status:413 };
    try {
      const header = atob(encoded.slice(0, 12));
      if (!header.startsWith('GIF87a') && !header.startsWith('GIF89a')) return { error:'The selected GIF file is invalid.', status:415 };
    } catch (_) { return { error:'The selected GIF file is invalid.', status:415 }; }
    const chunks = [];
    for (let offset = 0; offset < encoded.length; offset += GIF_CHUNK_CHARS) chunks.push(encoded.slice(offset, offset + GIF_CHUNK_CHARS));
    const marker = `${GIF_LEGACY_CHUNK_PREFIX}${chunks.length}:${byteLength}`;
    return { data:marker, mime, chunks, error:'' };
  }
  if (dataUrl.length > MAX_IMAGE_DATA) {
    return { error:`${label} photos must be compressed JPEG, PNG, or WebP images under about 270 KB.`, status:413 };
  }
  return { data:encoded, mime, chunks:[], error:'' };
}

async function parseForumMultipartGif(file, label) {
  if (!file || typeof file.arrayBuffer !== 'function') return { error:`${label} must be an animated GIF file.`, status:415 };
  const byteLength = Number(file.size) || 0;
  if (!byteLength || byteLength > MAX_GIF_BYTES) return { error:`${label} GIFs must be 8 MiB or smaller.`, status:413 };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const signature = String.fromCharCode(...bytes.subarray(0,6));
  if (signature !== 'GIF87a' && signature !== 'GIF89a') return { error:'The selected GIF file is invalid.', status:415 };
  const chunks = [];
  for (let offset = 0; offset < bytes.length; offset += GIF_CHUNK_BYTES) chunks.push(bytes.slice(offset, Math.min(bytes.length, offset + GIF_CHUNK_BYTES)));
  const marker = `${GIF_BINARY_CHUNK_PREFIX}${chunks.length}:${byteLength}`;
  return { data:marker, mime:'image/gif', chunks, binaryChunks:true, error:'' };
}

function base64ToBytes(encoded) {
  const binary = atob(String(encoded || ''));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return bytes;
}
function asChunkBytes(value) {
  // D1 reads BLOB columns as ordinary numeric arrays (Array.from), even when
  // the value was originally written as an ArrayBuffer or typed-array view.
  if (Array.isArray(value)) {
    const bytes = new Uint8Array(value.length);
    for (let index = 0; index < value.length; index++) {
      const byte = value[index];
      if (!Number.isInteger(byte) || byte < 0 || byte > 255) {
        throw new Error('The stored GIF attachment chunk contains invalid byte values.');
      }
      bytes[index] = byte;
    }
    return bytes;
  }
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  if (value && typeof value === 'object' && value.type === 'Buffer' && Array.isArray(value.data)) {
    return asChunkBytes(value.data);
  }
  if (typeof value === 'string') return base64ToBytes(value);
  throw new Error('The stored GIF attachment chunk is unreadable.');
}
function concatenateByteChunks(chunks) {
  const total = chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0);
  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { combined.set(chunk, offset); offset += chunk.byteLength; }
  return combined;
}
async function loadAttachmentBytes(env, kind, attachmentId, storedValue, mime) {
  const stored = String(storedValue || '');
  if (!stored) return new Uint8Array();
  if (mime === 'image/gif' && (stored.startsWith(GIF_BINARY_CHUNK_PREFIX) || stored.startsWith(GIF_LEGACY_CHUNK_PREFIX))) {
    const binaryMode = stored.startsWith(GIF_BINARY_CHUNK_PREFIX);
    const prefix = binaryMode ? GIF_BINARY_CHUNK_PREFIX : GIF_LEGACY_CHUNK_PREFIX;
    const marker = stored.slice(prefix.length).split(':');
    const expectedChunks = Math.max(0, Number(marker[0]) || 0);
    const expectedByteLength = Math.max(0, Number(marker[1]) || 0);
    if (!expectedChunks || expectedChunks > 64 || expectedByteLength > MAX_GIF_BYTES) {
      throw new Error('The stored GIF attachment index is invalid.');
    }
    const result = await env.PANTHEON_DB.prepare(`
      SELECT chunk_index, chunk_data FROM guild_forum_attachment_chunks
      WHERE attachment_kind = ? AND attachment_id = ?
      ORDER BY chunk_index ASC
    `).bind(kind, attachmentId).all();
    const rows = result.results || [];
    if (rows.length !== expectedChunks || rows.some((row, index) => Number(row.chunk_index) !== index)) {
      throw new Error('The GIF attachment is incomplete in forum storage.');
    }
    const bytes = !binaryMode && rows.every(row => typeof row.chunk_data === 'string')
      ? base64ToBytes(rows.map(row => String(row.chunk_data || '')).join(''))
      : concatenateByteChunks(rows.map(row => asChunkBytes(row.chunk_data)));
    if (expectedByteLength && bytes.byteLength !== expectedByteLength) {
      throw new Error('The stored GIF attachment length does not match its upload record.');
    }
    const signature = String.fromCharCode(...bytes.subarray(0, 6));
    if (signature !== 'GIF87a' && signature !== 'GIF89a') {
      throw new Error('The stored GIF attachment does not contain a valid GIF header.');
    }
    return bytes;
  }
  // Backward compatibility for the first GIF-capable release (base64 in image_data)
  // and all existing compressed JPEG/PNG/WebP attachments.
  return base64ToBytes(stored);
}

function cleanText(value, max) {
  return String(value || '').normalize('NFKC').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0,max);
}
function authorName(members, discordId) {
  const member = members.find(item => String(item?.profileConfirmedDiscordId || '').trim() === String(discordId));
  return String(member?.name || 'Pantheon Member').slice(0,60);
}
function postDto(row, actor) {
  return {
    id:String(row.id), authorDiscordId:String(row.author_discord_id), authorMemberId:String(row.author_member_id),
    authorName:String(row.author_name || 'Pantheon Member'), category:String(row.category || 'general'),
    title:String(row.title || ''), body:String(row.body || ''), hasImage:Number(row.has_image) === 1,
    commentsCount:Number(row.comments_count) || 0, pinned:Number(row.is_pinned) === 1,
    createdAt:Number(row.created_at) || 0, updatedAt:Number(row.updated_at) || 0,
    canEdit:String(row.author_discord_id) === actor.discordId,
    canDelete:String(row.author_discord_id) === actor.discordId || actor.role === 'admin'
  };
}

export async function onRequestGet({ request, env, data }) {
  try {
    const actor = await getActor(env, data?.session);
    if (actor.error) return jsonResponse({ error:actor.error }, actor.status);
    await ensureForumSchema(env);
    const url = new URL(request.url);
    const imageFor = cleanText(url.searchParams.get('imageFor'),80);
    if (imageFor) {
      const row = await env.PANTHEON_DB.prepare('SELECT image_data, image_mime FROM guild_forum_posts WHERE id = ? AND is_deleted = 0 AND image_data <> \'\' LIMIT 1').bind(imageFor).first();
      if (!row) return jsonResponse({ error:'Photo not found.' },404);
      const postMime = /^image\/(jpeg|png|webp|gif)$/.test(String(row.image_mime || '')) ? String(row.image_mime) : 'image/jpeg';
      const bytes = await loadAttachmentBytes(env, 'post', imageFor, row.image_data, postMime);
      return new Response(bytes, { status:200, headers:{
        'Content-Type':postMime,
        'Cache-Control':'private, max-age=300',
        'X-Content-Type-Options':'nosniff',
        'Content-Disposition':'inline'
      }});
    }
    const commentImageFor = cleanText(url.searchParams.get('commentImageFor'),80);
    if (commentImageFor) {
      const row = await env.PANTHEON_DB.prepare(`
        SELECT c.image_data, c.image_mime
        FROM guild_forum_comments c
        JOIN guild_forum_posts p ON p.id = c.post_id
        WHERE c.id = ? AND c.is_deleted = 0 AND p.is_deleted = 0 AND c.image_data <> ''
        LIMIT 1
      `).bind(commentImageFor).first();
      if (!row) return jsonResponse({ error:'Reply photo not found.' },404);
      const mime = /^image\/(jpeg|png|webp|gif)$/.test(String(row.image_mime || '')) ? String(row.image_mime) : 'image/jpeg';
      const bytes = await loadAttachmentBytes(env, 'comment', commentImageFor, row.image_data, mime);
      return new Response(bytes, { status:200, headers:{
        'Content-Type':mime,
        'Cache-Control':'private, max-age=300',
        'X-Content-Type-Options':'nosniff',
        'Content-Disposition':'inline'
      }});
    }
    const commentsFor = cleanText(url.searchParams.get('commentsFor'),80);
    if (commentsFor) {
      const post = await env.PANTHEON_DB.prepare('SELECT id FROM guild_forum_posts WHERE id = ? AND is_deleted = 0 LIMIT 1').bind(commentsFor).first();
      if (!post) return jsonResponse({ error:'Guild post not found.' },404);
      const rows = await env.PANTHEON_DB.prepare(`
        SELECT id, author_discord_id, author_member_id, parent_comment_id, body,
          CASE WHEN image_data <> '' THEN 1 ELSE 0 END AS has_image, created_at
        FROM guild_forum_comments WHERE post_id = ? AND is_deleted = 0
        ORDER BY created_at ASC LIMIT 100
      `).bind(commentsFor).all();
      return jsonResponse({ ok:true, comments:(rows.results || []).map(row => ({
        id:String(row.id), authorDiscordId:String(row.author_discord_id), authorMemberId:String(row.author_member_id),
        authorName:authorName(actor.members,row.author_discord_id), parentCommentId:String(row.parent_comment_id || ''),
        body:String(row.body || ''), hasImage:Number(row.has_image) === 1,
        createdAt:Number(row.created_at) || 0,
        canEdit:String(row.author_discord_id) === actor.discordId,
        canDelete:String(row.author_discord_id) === actor.discordId || actor.role === 'admin'
      })) });
    }
    const category = cleanText(url.searchParams.get('category'),24);
    const before = Number(url.searchParams.get('before')) || 0;
    const limit = Math.min(30, Math.max(1, Number(url.searchParams.get('limit')) || 20));
    const postColumns = `id, author_discord_id, author_member_id, category, title, body,
      CASE WHEN image_data <> '' THEN 1 ELSE 0 END AS has_image,
      comments_count, is_pinned, created_at, updated_at`;
    let rows;
    if (category && POST_CATEGORIES.has(category)) {
      rows = before
        ? await env.PANTHEON_DB.prepare(`SELECT ${postColumns} FROM guild_forum_posts WHERE is_deleted = 0 AND category = ? AND created_at < ? ORDER BY is_pinned DESC, created_at DESC LIMIT ?`).bind(category,before,limit).all()
        : await env.PANTHEON_DB.prepare(`SELECT ${postColumns} FROM guild_forum_posts WHERE is_deleted = 0 AND category = ? ORDER BY is_pinned DESC, created_at DESC LIMIT ?`).bind(category,limit).all();
    } else {
      rows = before
        ? await env.PANTHEON_DB.prepare(`SELECT ${postColumns} FROM guild_forum_posts WHERE is_deleted = 0 AND created_at < ? ORDER BY is_pinned DESC, created_at DESC LIMIT ?`).bind(before,limit).all()
        : await env.PANTHEON_DB.prepare(`SELECT ${postColumns} FROM guild_forum_posts WHERE is_deleted = 0 ORDER BY is_pinned DESC, created_at DESC LIMIT ?`).bind(limit).all();
    }
    const posts = (rows.results || []).map(row => postDto({ ...row, author_name:authorName(actor.members,row.author_discord_id) },actor));
    return jsonResponse({ ok:true, posts, nextBefore:posts.length ? Math.min(...posts.map(item => item.createdAt)) : 0, now:Date.now() });
  } catch (error) {
    return jsonResponse({ error:`Could not load the Guild Forum: ${String(error?.message || error).slice(0,180)}` },503);
  }
}

export async function onRequestPost({ request, env, data }) {
  try {
    const actor = await getActor(env, data?.session);
    if (actor.error) return jsonResponse({ error:actor.error },actor.status);
    await ensureForumSchema(env);
    let body;
    let multipartAttachment = null;
    const incomingContentType = String(request.headers.get('Content-Type') || '').toLowerCase();
    if (incomingContentType.includes('multipart/form-data')) {
      try {
        const form = await request.formData();
        const file = form.get('attachment');
        body = {
          type:String(form.get('type') || 'post'), postId:String(form.get('postId') || ''),
          title:String(form.get('title') || ''), category:String(form.get('category') || ''),
          body:String(form.get('body') || ''), parentCommentId:String(form.get('parentCommentId') || ''), imageDataUrl:''
        };
        if (file && typeof file.arrayBuffer === 'function') {
          multipartAttachment = await parseForumMultipartGif(file, 'Guild Forum attachment');
          if (multipartAttachment.error) return jsonResponse({ error:multipartAttachment.error },multipartAttachment.status || 415);
        }
      } catch (error) {
        return jsonResponse({ error:`Could not read the GIF upload: ${String(error?.message || error).slice(0,160)}` },400);
      }
    } else {
      try { body = await request.json(); } catch (_) { return jsonResponse({ error:'Expected a Guild Forum post.' },400); }
    }
    const kind = String(body?.type || 'post');
    const now = Date.now();
    if (kind === 'post') {
      const category = cleanText(body?.category,24).toLowerCase();
      const title = cleanText(body?.title,MAX_TITLE);
      const text = cleanText(body?.body,MAX_BODY);
      const imageDataUrl = String(body?.imageDataUrl || '');
      if (!POST_CATEGORIES.has(category)) return jsonResponse({ error:'Choose a valid Guild Forum category.' },400);
      if (category === 'announcement' && actor.role !== 'admin') return jsonResponse({ error:'Only administrators can publish guild announcements. You can still post achievements, runs, party calls, and general discussions.' },403);
      if (!title) return jsonResponse({ error:'Add a title to your post.' },400);
      if (!text && !imageDataUrl && !multipartAttachment) return jsonResponse({ error:'Add some text or an attachment to your post.' },400);
      const attachment = multipartAttachment || parseForumAttachmentDataUrl(imageDataUrl,'Guild Forum attachment');
      if (attachment.error) return jsonResponse({ error:attachment.error },attachment.status || 415);
      const imageData = attachment.data;
      const imageMime = attachment.mime;
      const recent = await env.PANTHEON_DB.prepare('SELECT COUNT(*) AS n FROM guild_forum_posts WHERE author_discord_id = ? AND created_at >= ? AND is_deleted = 0').bind(actor.discordId,now - WINDOW_MS).first();
      if (Number(recent?.n) >= 8) return jsonResponse({ error:'Please wait before creating another post. The Guild Forum has a short posting limit.' },429);
      const id = crypto.randomUUID();
      const statements = [env.PANTHEON_DB.prepare(`
        INSERT INTO guild_forum_posts (id, author_discord_id, author_member_id, category, title, body, image_data, image_mime, comments_count, is_pinned, is_deleted, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, ?, ?)
      `).bind(id,actor.discordId,String(actor.member.id),category,title,text,imageData,imageMime,now,now)];
      (attachment.chunks || []).forEach((chunk, index) => {
        const chunkValue = chunk instanceof Uint8Array ? chunk.buffer.slice(chunk.byteOffset, chunk.byteOffset + chunk.byteLength) : chunk;
        statements.push(env.PANTHEON_DB.prepare(`
          INSERT INTO guild_forum_attachment_chunks (attachment_kind, attachment_id, chunk_index, chunk_data)
          VALUES ('post', ?, ?, ?)
        `).bind(id,index,chunkValue));
      });
      if (statements.length > 1) await env.PANTHEON_DB.batch(statements); else await statements[0].run();
      return jsonResponse({ ok:true, post:{ id, authorDiscordId:actor.discordId, authorMemberId:String(actor.member.id), authorName:String(actor.member.name || 'Pantheon Member'), category, title, body:text, hasImage:!!imageData, commentsCount:0, pinned:false, createdAt:now, updatedAt:now, canDelete:true } });
    }
    if (kind === 'comment') {
      const postId = cleanText(body?.postId,80);
      const text = cleanText(body?.body,1500);
      const parentCommentId = cleanText(body?.parentCommentId,80);
      const imageDataUrl = String(body?.imageDataUrl || '');
      if (!postId || (!text && !imageDataUrl && !multipartAttachment)) return jsonResponse({ error:'Choose a post and write a reply or attach a photo or GIF.' },400);
      const attachment = multipartAttachment || parseForumAttachmentDataUrl(imageDataUrl,'Reply attachment');
      if (attachment.error) return jsonResponse({ error:attachment.error },attachment.status || 415);
      const imageData = attachment.data;
      const imageMime = attachment.mime;
      const post = await env.PANTHEON_DB.prepare('SELECT id FROM guild_forum_posts WHERE id = ? AND is_deleted = 0 LIMIT 1').bind(postId).first();
      if (!post) return jsonResponse({ error:'That guild forum post no longer exists.' },404);
      if (parentCommentId) {
        const parent = await env.PANTHEON_DB.prepare('SELECT id FROM guild_forum_comments WHERE id = ? AND post_id = ? AND is_deleted = 0 LIMIT 1').bind(parentCommentId,postId).first();
        if (!parent) return jsonResponse({ error:'The comment you are replying to could not be found.' },409);
      }
      const recent = await env.PANTHEON_DB.prepare('SELECT COUNT(*) AS n FROM guild_forum_comments WHERE author_discord_id = ? AND created_at >= ?').bind(actor.discordId,now - 60_000).first();
      if (Number(recent?.n) >= 30) return jsonResponse({ error:'You are replying too quickly. Please wait a moment.' },429);
      const id = crypto.randomUUID();
      const statements = [env.PANTHEON_DB.prepare(`INSERT INTO guild_forum_comments (id, post_id, author_discord_id, author_member_id, parent_comment_id, body, image_data, image_mime, created_at, is_deleted) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`)
        .bind(id,postId,actor.discordId,String(actor.member.id),parentCommentId,text,imageData,imageMime,now)];
      (attachment.chunks || []).forEach((chunk, index) => {
        const chunkValue = chunk instanceof Uint8Array ? chunk.buffer.slice(chunk.byteOffset, chunk.byteOffset + chunk.byteLength) : chunk;
        statements.push(env.PANTHEON_DB.prepare(`
          INSERT INTO guild_forum_attachment_chunks (attachment_kind, attachment_id, chunk_index, chunk_data)
          VALUES ('comment', ?, ?, ?)
        `).bind(id,index,chunkValue));
      });
      statements.push(env.PANTHEON_DB.prepare('UPDATE guild_forum_posts SET comments_count = comments_count + 1, updated_at = ? WHERE id = ?').bind(now,postId));
      if (statements.length > 1) await env.PANTHEON_DB.batch(statements); else await statements[0].run();
      return jsonResponse({ ok:true, comment:{ id, postId, authorDiscordId:actor.discordId, authorMemberId:String(actor.member.id), authorName:String(actor.member.name || 'Pantheon Member'), parentCommentId, body:text, hasImage:!!imageData, createdAt:now, canDelete:true } });
    }
    return jsonResponse({ error:'Unsupported Guild Forum action.' },400);
  } catch (error) {
    return jsonResponse({ error:`Could not save your Guild Forum entry: ${String(error?.message || error).slice(0,180)}` },503);
  }
}

export async function onRequestDelete({ request, env, data }) {
  try {
    const actor = await getActor(env, data?.session);
    if (actor.error) return jsonResponse({ error:actor.error },actor.status);
    await ensureForumSchema(env);
    const url = new URL(request.url);
    const commentId = cleanText(url.searchParams.get('commentId'),80);
    const postId = cleanText(url.searchParams.get('postId'),80);
    if (commentId) {
      const row = await env.PANTHEON_DB.prepare('SELECT id, post_id, author_discord_id FROM guild_forum_comments WHERE id = ? AND is_deleted = 0 LIMIT 1').bind(commentId).first();
      if (!row) return jsonResponse({ error:'Comment not found.' },404);
      if (String(row.author_discord_id) !== actor.discordId && actor.role !== 'admin') return jsonResponse({ error:'You can only remove your own comment.' },403);
      await env.PANTHEON_DB.batch([
        env.PANTHEON_DB.prepare('UPDATE guild_forum_comments SET is_deleted = 1 WHERE id = ?').bind(commentId),
        env.PANTHEON_DB.prepare(`UPDATE guild_forum_comments SET parent_comment_id = '' WHERE parent_comment_id = ? AND post_id = ?`).bind(commentId,String(row.post_id)),
        env.PANTHEON_DB.prepare('UPDATE guild_forum_posts SET comments_count = MAX(0, comments_count - 1), updated_at = ? WHERE id = ?').bind(Date.now(),String(row.post_id)),
        env.PANTHEON_DB.prepare("DELETE FROM guild_forum_attachment_chunks WHERE attachment_kind = 'comment' AND attachment_id = ?").bind(commentId)
      ]);
      return jsonResponse({ ok:true });
    }
    if (postId) {
      const row = await env.PANTHEON_DB.prepare('SELECT id, author_discord_id FROM guild_forum_posts WHERE id = ? AND is_deleted = 0 LIMIT 1').bind(postId).first();
      if (!row) return jsonResponse({ error:'Post not found.' },404);
      if (String(row.author_discord_id) !== actor.discordId && actor.role !== 'admin') return jsonResponse({ error:'You can only remove your own post.' },403);
      await env.PANTHEON_DB.batch([
        env.PANTHEON_DB.prepare('UPDATE guild_forum_posts SET is_deleted = 1, updated_at = ? WHERE id = ?').bind(Date.now(),postId),
        env.PANTHEON_DB.prepare('UPDATE guild_forum_comments SET is_deleted = 1 WHERE post_id = ?').bind(postId),
        env.PANTHEON_DB.prepare("DELETE FROM guild_forum_attachment_chunks WHERE (attachment_kind = 'post' AND attachment_id = ?) OR (attachment_kind = 'comment' AND attachment_id IN (SELECT id FROM guild_forum_comments WHERE post_id = ?))").bind(postId,postId)
      ]);
      return jsonResponse({ ok:true });
    }
    return jsonResponse({ error:'Choose a post or comment to remove.' },400);
  } catch (error) {
    return jsonResponse({ error:`Could not remove Guild Forum entry: ${String(error?.message || error).slice(0,180)}` },503);
  }
}

export async function onRequestPatch({ request, env, data }) {
  try {
    const actor = await getActor(env, data?.session);
    if (actor.error) return jsonResponse({ error:actor.error },actor.status);
    await ensureForumSchema(env);
    let body;
    try { body = await request.json(); } catch (_) { return jsonResponse({ error:'Expected a Guild Forum update.' },400); }
    const kind = String(body?.type || 'pin');
    const now = Date.now();

    if (kind === 'edit-post') {
      const postId = cleanText(body?.postId,80);
      const title = cleanText(body?.title,MAX_TITLE);
      const text = cleanText(body?.body,MAX_BODY);
      const category = cleanText(body?.category,24).toLowerCase();
      if (!postId) return jsonResponse({ error:'Post ID is required.' },400);
      if (!title) return jsonResponse({ error:'A post title is required.' },400);
      if (!POST_CATEGORIES.has(category)) return jsonResponse({ error:'Choose a valid Guild Forum category.' },400);
      if (category === 'announcement' && actor.role !== 'admin') return jsonResponse({ error:'Only administrators can mark a post as a guild announcement.' },403);
      const existing = await env.PANTHEON_DB.prepare('SELECT id, author_discord_id, image_data FROM guild_forum_posts WHERE id = ? AND is_deleted = 0 LIMIT 1').bind(postId).first();
      if (!existing) return jsonResponse({ error:'Post not found.' },404);
      if (String(existing.author_discord_id) !== actor.discordId) return jsonResponse({ error:'You can only edit your own post.' },403);
      if (!text && !String(existing.image_data || '')) return jsonResponse({ error:'A post must contain text or an attached image/GIF.' },400);
      const result = await env.PANTHEON_DB.prepare(`UPDATE guild_forum_posts SET category = ?, title = ?, body = ?, updated_at = ? WHERE id = ? AND author_discord_id = ? AND is_deleted = 0`)
        .bind(category,title,text,now,postId,actor.discordId).run();
      if (Number(result?.meta?.changes) !== 1) return jsonResponse({ error:'Post could not be updated. Refresh and try again.' },409);
      return jsonResponse({ ok:true, updatedAt:now });
    }

    if (kind === 'edit-comment') {
      const commentId = cleanText(body?.commentId,80);
      const text = cleanText(body?.body,1500);
      if (!commentId) return jsonResponse({ error:'Reply ID is required.' },400);
      const existing = await env.PANTHEON_DB.prepare(`SELECT c.id, c.post_id, c.author_discord_id, c.image_data, p.is_deleted AS post_deleted
        FROM guild_forum_comments c JOIN guild_forum_posts p ON p.id = c.post_id
        WHERE c.id = ? AND c.is_deleted = 0 LIMIT 1`).bind(commentId).first();
      if (!existing || Number(existing.post_deleted) === 1) return jsonResponse({ error:'Reply not found.' },404);
      if (String(existing.author_discord_id) !== actor.discordId) return jsonResponse({ error:'You can only edit your own reply.' },403);
      if (!text && !String(existing.image_data || '')) return jsonResponse({ error:'A reply must contain text or an attached image/GIF.' },400);
      const result = await env.PANTHEON_DB.prepare(`UPDATE guild_forum_comments SET body = ? WHERE id = ? AND author_discord_id = ? AND is_deleted = 0`)
        .bind(text,commentId,actor.discordId).run();
      if (Number(result?.meta?.changes) !== 1) return jsonResponse({ error:'Reply could not be updated. Refresh and try again.' },409);
      return jsonResponse({ ok:true });
    }

    // Pinning remains an administrator-only moderation action.
    if (kind === 'pin') {
      if (actor.role !== 'admin') return jsonResponse({ error:'Only administrators can pin Guild Forum posts.' },403);
      const postId = cleanText(body?.postId,80);
      if (!postId) return jsonResponse({ error:'Post ID is required.' },400);
      const pinned = body?.pinned === true ? 1 : 0;
      const result = await env.PANTHEON_DB.prepare('UPDATE guild_forum_posts SET is_pinned = ?, updated_at = ? WHERE id = ? AND is_deleted = 0').bind(pinned,now,postId).run();
      if (Number(result?.meta?.changes) !== 1) return jsonResponse({ error:'Post not found.' },404);
      return jsonResponse({ ok:true, pinned:!!pinned });
    }
    return jsonResponse({ error:'Unsupported Guild Forum update.' },400);
  } catch (error) {
    return jsonResponse({ error:`Could not update Guild Forum entry: ${String(error?.message || error).slice(0,180)}` },503);
  }
}
