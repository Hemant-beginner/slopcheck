'use strict';
// 24.1.0: a status code is a fact, and each fact means one thing.
//
// Every verdict in this tool rests on an answer from somebody else's server, and the
// answers are not interchangeable. A 404 is the registry saying it does not have the
// name; a 401, a 403, a 429 and a 500 are the registry saying something about itself.
// Only the first may become "not on registry", because a tool that reads every failure
// as a missing package invents typos during an outage and blames a person for them.

const FACTS = {
  404: {
    outcome: 'not-on-registry',
    meaning: 'the registry says it does not have this name',
    mayBeMissing: true,
    sentence: (registry) => registry + ' does not have this name'
  },
  401: {
    outcome: 'unauthorised',
    meaning: 'the registry asked for credentials and did not accept the ones it was given',
    mayBeMissing: false,
    sentence: (registry) => registry + ' refused the credentials this run offered'
  },
  403: {
    outcome: 'forbidden',
    meaning: 'the registry understood the request and refused to answer it',
    mayBeMissing: false,
    sentence: (registry) => registry + ' refused to answer for this name'
  },
  429: {
    outcome: 'throttled',
    meaning: 'the registry asked the run to slow down and still would not answer',
    mayBeMissing: false,
    sentence: (registry) => registry + ' throttled the scan'
  },
  server: {
    outcome: 'registry-error',
    meaning: 'the registry failed while answering, so the answer is about the registry',
    mayBeMissing: false,
    sentence: (registry) => registry + ' failed to answer'
  },
  none: {
    outcome: 'unreachable',
    meaning: 'the registry did not answer at all',
    mayBeMissing: false,
    sentence: (registry) => registry + ' did not answer'
  }
};

// The fact for one status, from the status alone. 5xx is one fact rather than five,
// because a server that fails is failing whatever number it picks.
function statusFact(status) {
  const code = Number(status) || 0;
  if (FACTS[code]) return Object.assign({ status: code }, FACTS[code]);
  if (code >= 500 && code <= 599) return Object.assign({ status: code }, FACTS.server);
  if (code === 0) return Object.assign({ status: 0 }, FACTS.none);
  // Anything else is a refusal with no meaning this tool can name: still not a missing
  // name, and the sentence says so in its own words.
  return { status: code, outcome: 'refused', mayBeMissing: false,
    meaning: 'the registry answered with a status this run cannot read as an answer',
    sentence: (registry) => registry + ' answered with HTTP ' + code + ', which is not an answer about this name' };
}

module.exports = { statusFact, FACTS };
