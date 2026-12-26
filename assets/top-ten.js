(function (root) {
  'use strict';

  // The caller supplies ten places with the incoming article already removed.
  function placementChanges(places, rank, strategy) {
    const changes = [];
    const direction = {up:-1, down:1, replace:0}[strategy];
    for (let place = rank; place >= 1 && place <= 10; place += direction) {
      const article = places[place - 1];
      if (!article) break;
      const next = place + direction;
      changes.push({article, rank:direction && next >= 1 && next <= 10 ? next : null});
      if (!direction) break;
    }
    return changes;
  }

  function revisions(changes) {
    return changes.map(({article}) => [article.id, article.updatedAt]);
  }

  function withRank(article, field, rank) {
    const updated = {...article};
    if (rank == null) delete updated[field];
    else updated[field] = rank;
    return updated;
  }

  const model = {placementChanges, revisions, withRank};
  if (typeof module === 'object' && module.exports) module.exports = model;
  else root.topTenModel = model;
})(typeof window === 'object' ? window : globalThis);
