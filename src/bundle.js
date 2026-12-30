'use strict';
// 14.0.0: a policy bundle.
//
// One policy is one file until it needs a baseline, a key and a feed list, and then it
// is a directory somebody has to assemble by hand in every repository. A bundle is that
// directory made explicit: a manifest naming every file with its checksum, so what
// arrives is what was signed and what was reviewed.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const configFile = require('./config.js');

const MANIFEST = 'manifest.json';
const BUNDLE_VERSION = 1;

function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

// Everything the bundle holds, named relative to the bundle so it can be copied to
// another machine and still verify.
function collect(policyPath, extra) {
  const files = [{ path: path.basename(policyPath), from: policyPath, role: 'policy' }];
  for (const file of extra) {
    const resolved = path.resolve(file);
    files.push({ path: path.basename(resolved), from: resolved, role: path.extname(resolved) === '.pem' ? 'key' : 'baseline' });
  }
  // A signature beside the policy travels with it.
  const sig = policyPath + '.sig';
  if (fs.existsSync(sig)) files.push({ path: path.basename(policyPath) + '.sig', from: sig, role: 'signature' });
  return files;
}

function build({ policyPath, out, extra = [], force = false }) {
  const dir = path.resolve(out);
  if (fs.existsSync(path.join(dir, MANIFEST)) && !force) {
    return { error: 'a bundle already exists at ' + dir + '; --force overwrites it' };
  }
  let parsed;
  try { parsed = configFile.loadPolicy(policyPath, null); }
  catch (err) { return { error: err.message }; }
  const files = collect(parsed.path, extra);
  fs.mkdirSync(dir, { recursive: true });
  const manifest = { bundleVersion: BUNDLE_VERSION, created: new Date().toISOString().slice(0, 10), policy: files[0].path, files: [] };
  for (const file of files) {
    let buffer;
    try { buffer = fs.readFileSync(file.from); }
    catch (err) { return { error: 'cannot read ' + file.from + ': ' + (err.code || err.message) }; }
    fs.writeFileSync(path.join(dir, file.path), buffer);
    manifest.files.push({ path: file.path, role: file.role, sha256: sha256(buffer), bytes: buffer.length });
  }
  fs.writeFileSync(path.join(dir, MANIFEST), JSON.stringify(manifest, null, 2) + '\n');
  return { dir, manifest, policy: parsed.policy };
}

// Verified on load, every time: a bundle whose files do not match its manifest is
// refused with the file that changed named, because a policy that arrives half-right is
// worse than one that does not arrive.
function load(dir) {
  const root = path.resolve(dir);
  const manifestPath = path.join(root, MANIFEST);
  let manifest;
  try { manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')); }
  catch (err) {
    return { error: 'no readable ' + MANIFEST + ' at ' + root + ': ' + (err.code || err.message) };
  }
  if (!manifest || !Array.isArray(manifest.files) || !manifest.policy) {
    return { error: MANIFEST + ' at ' + root + ' does not name its files and its policy' };
  }
  if (manifest.bundleVersion > BUNDLE_VERSION) {
    return { error: 'bundle at ' + root + ' is version ' + manifest.bundleVersion + ', and this tool reads version ' + BUNDLE_VERSION };
  }
  const changed = [];
  for (const file of manifest.files) {
    const full = path.join(root, file.path);
    let buffer;
    try { buffer = fs.readFileSync(full); }
    catch (err) { changed.push(file.path + ' is missing'); continue; }
    if (sha256(buffer) !== file.sha256) changed.push(file.path + ' has changed since the bundle was made');
  }
  if (changed.length) {
    return { error: 'the bundle at ' + root + ' does not match its manifest: ' + changed.join('; ') };
  }
  let parsed;
  try { parsed = configFile.loadPolicy(path.join(root, manifest.policy), null); }
  catch (err) { return { error: 'the policy in the bundle at ' + root + ' could not be read: ' + err.message }; }
  return { dir: root, manifest, policy: parsed.policy, policyPath: parsed.path };
}

module.exports = { build, load, sha256, MANIFEST, BUNDLE_VERSION };
