# Pantheon Tools r64 package contents

Root-level Cloudflare Pages files. Replace matching files in the existing GitHub repository and push to its configured production branch.

Main fix: the Events strip was previously nested inside `#overview-page`, so it disappeared whenever the user navigated to another tool. It is now mounted globally after the main toolbar.
