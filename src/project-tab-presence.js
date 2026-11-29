export function createProjectTabPresence({
  tabId,
  now = () => Date.now(),
  staleAfterMs = 30000,
  onConflict = () => {}
} = {}) {
  if (typeof tabId !== 'string' || !tabId) throw new Error('标签页 ID 无效');
  const peers = new Map();
  const notified = new Set();
  let projectId = null;

  function prune() {
    const time = now();
    for (const [peerId, peer] of peers) {
      if (time - peer.lastSeen > staleAfterMs) {
        peers.delete(peerId);
        notified.delete(peerId + ':' + peer.projectId);
      }
    }
  }

  function notifyConflict(peerId, peerProjectId) {
    if (!projectId || projectId !== peerProjectId) return;
    const key = peerId + ':' + peerProjectId;
    if (notified.has(key)) return;
    notified.add(key);
    try { onConflict({ projectId, peerTabId: peerId }); } catch (_) {}
  }

  function setProject(nextProjectId) {
    projectId = typeof nextProjectId === 'string' && nextProjectId ? nextProjectId : null;
    prune();
    for (const [peerId, peer] of peers) notifyConflict(peerId, peer.projectId);
    return getConflicts();
  }

  function receive(message) {
    prune();
    if (!message || typeof message !== 'object' || message.tabId === tabId ||
        typeof message.tabId !== 'string' || !message.tabId) return null;
    if (message.type === 'probe') {
      return projectId ? { type: 'heartbeat', tabId, projectId, sentAt: now() } : null;
    }
    if (message.type === 'close') {
      const peer = peers.get(message.tabId);
      peers.delete(message.tabId);
      if (peer) notified.delete(message.tabId + ':' + peer.projectId);
      return null;
    }
    if (!['open', 'heartbeat'].includes(message.type) ||
        typeof message.projectId !== 'string' || !message.projectId) return null;
    const previous = peers.get(message.tabId);
    if (previous && previous.projectId !== message.projectId) {
      notified.delete(message.tabId + ':' + previous.projectId);
    }
    peers.set(message.tabId, { projectId: message.projectId, lastSeen: now() });
    notifyConflict(message.tabId, message.projectId);
    return null;
  }

  function getConflicts() {
    prune();
    return [...peers.entries()]
      .filter(([, peer]) => projectId && peer.projectId === projectId)
      .map(([peerTabId]) => peerTabId);
  }

  function message(type = 'heartbeat') {
    return { type, tabId, projectId, sentAt: now() };
  }

  return { setProject, receive, getConflicts, message };
}
