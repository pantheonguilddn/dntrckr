import { registrationWriteViolation } from './functions/_utils/registration-guard.js';
const session={discordId:'bio-discord-123456',username:'Bio',label:'Bio',role:'member'};
const make=()=>({settings:{memberDirectory:[{id:'member-bio',name:'Bio',trackerRosterId:'bio-roster',profileConfirmedDiscordId:session.discordId,characters:['Levikins'],characterProfiles:[{name:'Levikins',job:'Artillery',trackerEnabled:true,isMain:true}]},{id:'member-other',name:'Other',trackerRosterId:'other-roster',profileConfirmedDiscordId:'other-discord',characters:['OtherChar'],characterProfiles:[{name:'OtherChar',job:'Sniper',trackerEnabled:true,isMain:true}]}],rosters:[{id:'bio-roster',name:'Bio',characters:['Levikins']},{id:'other-roster',name:'Other',characters:['OtherChar']}],memberRosterMasterVersion:1,memberResetMarkers:{},categories:[],lootWeights:{},analyticsHistoryClearedAt:0,analyticsHistoryClearedBy:'',teamBuilder:{},versionControl:{},characterJobs:{Levikins:{job:'Artillery'}}},cells:{},weeklyArchive:{},completionTiming:{},characterJobs:{}});
for (const op of ['add','remove','add-empty-roster-id']) {
 const a=make(), b=structuredClone(a);
 const bio=b.settings.memberDirectory[0];
 if(op==='add'){bio.characters.push('NewChar');bio.characterProfiles.push({name:'NewChar',job:'Saleana',trackerEnabled:true,isMain:false});b.settings.rosters[0].characters.push('NewChar');b.settings.characterJobs.NewChar={job:'Saleana'};}
 if(op==='remove'){bio.characters=bio.characters.filter(x=>x!=='Levikins');bio.characterProfiles=bio.characterProfiles.filter(x=>x.name!=='Levikins');b.settings.rosters[0].characters=b.settings.rosters[0].characters.filter(x=>x!=='Levikins');}
 if(op==='add-empty-roster-id'){bio.trackerRosterId=''; b.settings.rosters[0].id='bio-roster'; bio.characters.push('NewChar');bio.characterProfiles.push({name:'NewChar',job:'Saleana',trackerEnabled:true,isMain:false});b.settings.rosters[0].characters.push('NewChar');}
 console.log(op, registrationWriteViolation(a,b,session,{enforceForAdmin:true}));
}
