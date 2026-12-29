# Releasing & publishing this plugin

Everything below is done once; afterwards each new version is just 3 commands.

## 0. One-time local setup

The repo already points at `XTESLA369` (manifest `author` / `authorUrl`, LICENSE, README links).
Only the commit author still has to be set:

```bash
git config user.name  "XTESLA369"
git config user.email "XTESLA369@users.noreply.github.com"
git commit --amend --reset-author --no-edit     # rewrite the initial commit author
```

## 1. Create the GitHub repo and push

```bash
# with the GitHub CLI (brew install gh && gh auth login)
gh repo create canvas-image-quick-rename --public --source=. --remote=origin --push

# …or manually: create an empty repo on github.com, then
git remote add origin git@github.com:XTESLA369/canvas-image-quick-rename.git
git branch -M main
git push -u origin main
```

## 2. Publish a release

The tag **must equal** `manifest.json`'s `version` (no `v` prefix) — the community bot checks this.

```bash
# bump the version in manifest.json + versions.json first
git commit -am "chore: release 1.0.0"
git tag 1.0.0
git push --follow-tags
```

`.github/workflows/release.yml` then runs `npm ci && npm test && npm run build`, **attests the
build provenance** of the artifacts and creates the GitHub release with the release notes and the
three assets (`main.js`, `manifest.json`, `styles.css`).

No local git? Run it from the browser instead: **Actions → Release → Run workflow**, type the
version (e.g. `1.0.0`) and start it. The workflow creates the tag and the release for you.

Checklist for the release page:

- [ ] tag == `manifest.version` (e.g. `1.0.0`)
- [ ] three assets attached: `main.js`, `manifest.json`, `styles.css`
- [ ] release notes are filled in (a release without a description is flagged in review)
- [ ] assets carry a build provenance attestation — only possible when the workflow built them;
      a release uploaded by hand stays unattested
      (`gh attestation verify main.js --repo XTESLA369/canvas-image-quick-rename`)
- [ ] `versions.json` contains `"1.0.0": "1.5.0"`

If you ever upload the assets by hand, the release stays “unattested” — upload the release notes
manually too, otherwise the "The release has no description" recommendation comes back.

## 3. Submit to the Obsidian community directory

1. Fork [`obsidianmd/obsidian-releases`](https://github.com/obsidianmd/obsidian-releases).
2. Edit `community-plugins.json` and append an entry (follow the instructions in the PR template —
   historically new entries go at the **end** of the array):

   ```json
   {
     "id": "canvas-image-quick-rename",
     "name": "Canvas Image Quick Rename",
     "author": "XTESLA369",
     "description": "Rename image nodes right inside Canvas: select an image and press F2 to give a Snipaste or pasted screenshot a proper name, with every link updated.",
     "repo": "XTESLA369/canvas-image-quick-rename"
   }
   ```

   `id` must match `manifest.json` → `id`; `description` should be identical to the manifest one.
3. Open the pull request and tick every box in the PR template.
4. Wait for the bot (`ObsidianReviewsBot`) to validate. It checks, among other things:
   repo is public · `manifest.json` at the repo root · release exists for the tag with `main.js`
   attached · description has no trailing period and does not say “Obsidian” · name does not start with
   “Obsidian” · a `LICENSE` file exists · `obsidian` is not listed under `dependencies`.
5. A maintainer merges the PR — the plugin then shows up in Obsidian's “Browse” list within a day
   (usually within hours).

Official requirements:
[Submission requirements for plugins](https://docs.obsidian.md/Plugins/Releasing/Submission+requirements+for+plugins) ·
[Plugin guidelines](https://docs.obsidian.md/Plugins/Releasing/Plugin+guidelines).

## Version bump helper

```bash
# bump manifest.json + versions.json, commit, tag, push
node -e '
const fs=require("fs");const v=process.argv[1];
const m=JSON.parse(fs.readFileSync("manifest.json"));const o=m.version;m.version=v;
fs.writeFileSync("manifest.json",JSON.stringify(m,null,"\t")+"\n");
const vs=JSON.parse(fs.readFileSync("versions.json"));vs[v]=m.minAppVersion;
fs.writeFileSync("versions.json",JSON.stringify(vs,null,"\t")+"\n");
console.log(o+" -> "+v);' 1.0.1
git commit -am "chore: release 1.0.1"
git tag 1.0.1 && git push --follow-tags
```
