# Pantheon Tools r64 deployment

Extract this package into the existing GitHub repository, keep `.git`, replace matching files, then commit and push to the Cloudflare Pages production branch.

Verify `/version.json` reports `1.6.9-r64`. No D1 migration, new secrets, companion Worker, or manual Wrangler deployment is required.
