'use strict';
// 12.8.0: registry signatures.
//
// npm signs every release it publishes and serves the keys to check the signature
// with. A signature that verifies proves the release the registry hands you is the
// release the registry signed; one that does not verify is the loudest thing this
// tool can find.
//
// Most of the registry is unsigned, and that is the normal state of a package
// published before signing existed. So unsigned is reported as unsigned, in those
// words, and never as invalid: a check that called the ordinary case a failure would
// be a check nobody could act on.
const crypto = require('crypto');

// The message npm signs, byte for byte: name@version:integrity.
function message(name, version, integrity) {
  return name + '@' + version + ':' + integrity;
}

function publicKey(entry) {
  try {
    return crypto.createPublicKey({ key: Buffer.from(entry.key, 'base64'), format: 'der', type: 'spki' });
  } catch (e) {
    return null;
  }
}

// One signature, one key, one answer. `keys` is what the registry published; an
// unknown key id means the question cannot be answered, which is not the same as a
// bad signature and is not reported as one.
function verifyOne({ name, version, integrity, signature, keys }) {
  if (!signature || !signature.keyid || !signature.sig) return { status: 'unknown', why: 'the release carries a signature with no key id or no value' };
  const entry = (keys || []).find((k) => k.keyid === signature.keyid);
  if (!entry) return { status: 'unknown', keyid: signature.keyid, why: 'the registry publishes no key with this id' };
  const key = publicKey(entry);
  if (!key) return { status: 'unknown', keyid: signature.keyid, why: 'the published key could not be read' };
  let ok = false;
  try {
    ok = crypto.verify('sha256', Buffer.from(message(name, version, integrity), 'utf8'), key,
      Buffer.from(signature.sig, 'base64'));
  } catch (e) {
    return { status: 'unknown', keyid: signature.keyid, why: 'the signature could not be checked: ' + e.message };
  }
  return ok
    ? { status: 'verified', keyid: signature.keyid }
    : { status: 'invalid', keyid: signature.keyid, why: 'the signature does not match the release this registry served' };
}

// What one package's answer adds up to. Only npm publishes signatures, so every
// other ecosystem is "not supported" rather than "unsigned": the registry never
// offered the question.
function answer({ ecosystem, name, info, keys }) {
  if (ecosystem !== 'npm') return { status: 'not-supported', why: 'this registry publishes no release signatures' };
  const body = info && info.status === 200 ? info.body : null;
  if (!body) return { status: 'unknown', why: 'the registry did not answer' };
  const signatures = body.signatures || [];
  if (!signatures.length) return { status: 'unsigned', why: 'the release carries no signature' };
  if (!body.integrity) return { status: 'unknown', why: 'the release carries a signature but no integrity string to check it against' };
  const results = signatures.map((signature) => verifyOne({
    name: body.name || name,
    version: body.latest,
    integrity: body.integrity,
    signature,
    keys
  }));
  const invalid = results.find((r) => r.status === 'invalid');
  if (invalid) return { status: 'invalid', keyid: invalid.keyid, why: invalid.why };
  const verified = results.find((r) => r.status === 'verified');
  if (verified) return { status: 'verified', keyid: verified.keyid, why: null };
  return results[0] || { status: 'unknown', why: 'no signature could be checked' };
}

function counts(results) {
  const out = { verified: 0, invalid: 0, unsigned: 0, unknown: 0, notSupported: 0 };
  for (const result of results) {
    const state = result.signature && result.signature.status;
    if (state === 'verified') out.verified++;
    else if (state === 'invalid') out.invalid++;
    else if (state === 'unsigned') out.unsigned++;
    else if (state === 'not-supported') out.notSupported++;
    else out.unknown++;
  }
  return out;
}

module.exports = { message, verifyOne, answer, counts };
