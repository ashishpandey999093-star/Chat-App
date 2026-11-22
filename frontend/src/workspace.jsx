import { useCallback, useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { ArrowLeft, ArrowUp, Check, CheckCheck, ImagePlus, LogOut, MessageCircle, Plus, Search, X } from 'lucide-react';
import { api, endpoint } from './api';
import { Wordmark } from './wordmark';

const dateLabel = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const timeLabel = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const byDate = (first, second) => new Date(first.createdAt) - new Date(second.createdAt) || first.id.localeCompare(second.id);
const byLatest = (first, second) => new Date(second.updatedAt) - new Date(first.updatedAt);
const roomPath = (id) => `/conversations/${encodeURIComponent(id)}`;

function mergeMessages(existing, incoming) {
  return [...new Map([...existing, ...incoming].map((item) => [item.id, item])).values()].sort(byDate);
}

function day(value) {
  return new Date(value).toDateString();
}

function dayDisplay(value) {
  if (day(value) === day(Date.now())) return 'Today';
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  return day(value) === day(yesterday) ? 'Yesterday' : dateLabel.format(new Date(value));
}

function Avatar({ user, online = false, size = '' }) {
  const initials = user.name.split(/\s+/).slice(0, 2).map((part) => [...part][0]).join('');
  return <span className={`avatar ${size} ${user.color}`} aria-hidden="true">{initials}{online && <i />}</span>;
}

function Attachment({ image, token }) {
  const [src, setSrc] = useState('');
  const [error, setError] = useState(false);
  useEffect(() => {
    const aborter = new AbortController();
    let objectUrl;
    api(`/images/${image.id}`, { token, binary: true, signal: aborter.signal }).then((blob) => {
      if (aborter.signal.aborted) return;
      objectUrl = URL.createObjectURL(blob);
      setSrc(objectUrl);
    }).catch((failure) => { if (failure.name !== 'AbortError') setError(true); });
    return () => { aborter.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [image.id, token]);
  if (error) return <p className="attachment-placeholder">Image unavailable</p>;
  if (!src) return <p className="attachment-placeholder">Loading image…</p>;
  return <a className="attachment" href={src} download={image.name}><img src={src} alt={image.name || 'Image attachment'} /></a>;
}

function NewConversation({ request, onClose, onSelect }) {
  const dialog = useRef(null);
  const [search, setSearch] = useState('');
  const [people, setPeople] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  const [opening, setOpening] = useState(false);
  useEffect(() => { dialog.current.showModal(); }, []);
  useEffect(() => {
    const aborter = new AbortController();
    const timer = setTimeout(() => {
      setBusy(true);
      setError('');
      request(`/people?q=${encodeURIComponent(search)}`, { signal: aborter.signal }).then((result) => {
        if (!aborter.signal.aborted) setPeople(result.people);
      }).catch((failure) => { if (!aborter.signal.aborted) setError(failure.message); })
        .finally(() => { if (!aborter.signal.aborted) setBusy(false); });
    }, 150);
    return () => { clearTimeout(timer); aborter.abort(); };
  }, [request, search]);

  async function start(person) {
    setOpening(true);
    setError('');
    try {
      const result = await request('/conversations', { method: 'POST', body: { peer: person.id } });
      onSelect(result.conversation);
    } catch (failure) { setError(failure.message); setOpening(false); }
  }

  return <dialog ref={dialog} className="person-dialog" onCancel={onClose} onClick={(event) => { if (event.target === dialog.current) onClose(); }}>
    <div className="dialog-content">
      <div className="dialog-head"><h2>New message</h2><button className="icon-button" aria-label="Close" onClick={onClose}><X size={20} /></button></div>
      <label className="search"><Search size={17} /><input autoFocus placeholder="Search people" aria-label="Search people" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
      {error && <p className="error-text" role="alert">{error}</p>}
      <div className="people-list">{people.map((person) => <button key={person.id} className="person" onClick={() => start(person)} disabled={opening}><Avatar user={person} size="small" /><span>{person.name}</span><Plus size={18} /></button>)}</div>
      {!people.length && <p className="subtle">{busy ? 'Loading people…' : 'No people match your search.'}</p>}
    </div>
  </dialog>;
}

export function Workspace({ session, onLogout }) {
  const { user, token } = session;
  const [rooms, setRooms] = useState([]);
  const [roomId, setRoomId] = useState('');
  const [threads, setThreads] = useState({});
  const [paging, setPaging] = useState({});
  const [connected, setConnected] = useState(false);
  const [typing, setTyping] = useState({});
  const [search, setSearch] = useState('');
  const [drafts, setDrafts] = useState({});
  const [attachment, setAttachment] = useState(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [loading, setLoading] = useState(true);
  const socket = useRef(null);
  const typingTimer = useRef(null);
  const typingRoom = useRef('');
  const lastTyped = useRef(0);
  const incomingTimers = useRef(new Map());
  const scroll = useRef(null);
  const scrollAnchor = useRef(null);
  const fileInput = useRef(null);
  const retry = useRef(null);
  const atBottom = useRef(true);
  const latestMarked = useRef('');
  const selected = rooms.find((room) => room.id === roomId);
  const messages = threads[roomId] || [];
  const latest = messages.at(-1);
  const draft = drafts[roomId] || '';

  const request = useCallback((path, options) => api(path, { ...options, token }), [token]);

  const refreshRooms = useCallback(async () => {
    const data = await request('/conversations');
    setRooms(data.conversations);
    setRoomId((id) => id || data.conversations[0]?.id || '');
  }, [request]);

  const updateThread = useCallback((message) => {
    setThreads((value) => ({ ...value, [message.conversation]: mergeMessages(value[message.conversation] || [], [message]) }));
    setRooms((value) => value.map((room) => {
      if (room.id !== message.conversation || (room.last && byDate(room.last, message) >= 0)) return room;
      return { ...room, last: message, updatedAt: message.createdAt,
        unread: message.sender !== user.id && (!room.readAt || new Date(room.readAt) < new Date(message.createdAt)) };
    }).sort(byLatest));
  }, [user.id]);

  const refreshThread = useCallback(async (id, signal) => {
    const data = await request(`${roomPath(id)}/messages`, { signal });
    if (signal?.aborted) return;
    setThreads((value) => ({ ...value, [id]: mergeMessages(value[id] || [], data.messages) }));
    setPaging((value) => ({ ...value, [id]: data.hasMore && (!value[id]?.old || value[id].more) ? { ...value[id], more: true } : value[id] || { more: false } }));
  }, [request]);

  useEffect(() => {
    let live = true;
    function load() {
      refreshRooms().catch((failure) => {
        if (live) setError(failure.status === 401 ? 'Your session ended. Sign out, then sign in again.' : failure.message);
      }).finally(() => { if (live) setLoading(false); });
    }
    load();
    const client = io(endpoint || undefined, { auth: { token } });
    socket.current = client;
    client.on('connect', () => { setConnected(true); setError(''); load(); });
    client.on('disconnect', () => setConnected(false));
    client.on('connect_error', () => setConnected(false));
    client.on('message', (message) => { updateThread(message); load(); });
    client.on('presence', ({ user: id, online }) => setRooms((value) => value.map((room) => room.peer.id === id ? { ...room, online } : room)));
    client.on('read', ({ conversation, user: reader, at }) => setRooms((value) => value.map((room) => {
      if (room.id !== conversation) return room;
      if (reader !== user.id) return { ...room, peerReadAt: at };
      return { ...room, readAt: at, unread: Boolean(room.last?.sender !== user.id && room.last && new Date(room.last.createdAt) > new Date(at)) };
    })));
    client.on('typing', ({ conversation, active }) => {
      clearTimeout(incomingTimers.current.get(conversation));
      setTyping((value) => ({ ...value, [conversation]: active }));
      if (active) incomingTimers.current.set(conversation, setTimeout(() => {
        setTyping((value) => ({ ...value, [conversation]: false }));
        incomingTimers.current.delete(conversation);
      }, 2800));
    });
    return () => {
      live = false;
      client.removeAllListeners();
      client.disconnect();
      for (const timer of incomingTimers.current.values()) clearTimeout(timer);
      incomingTimers.current.clear();
      clearTimeout(typingTimer.current);
    };
  }, [token, user.id, refreshRooms, updateThread]);

  useEffect(() => {
    if (!roomId) return;
    const aborter = new AbortController();
    refreshThread(roomId, aborter.signal).catch((failure) => { if (!aborter.signal.aborted) setError(failure.message); });
    return () => aborter.abort();
  }, [roomId, connected, refreshThread]);

  useEffect(() => {
    const region = scroll.current;
    if (!region) return;
    if (scrollAnchor.current != null) {
      region.scrollTop = region.scrollHeight - scrollAnchor.current;
      scrollAnchor.current = null;
    } else if (atBottom.current || latest?.sender === user.id) region.scrollTop = region.scrollHeight;
  }, [messages, roomId, mobileOpen, latest?.sender, user.id]);

  useEffect(() => {
    if (!roomId || !latest || latest.sender === user.id || latestMarked.current === latest.id) return;
    if (window.matchMedia('(max-width: 720px)').matches && !mobileOpen) return;
    function mark() {
      if (document.hidden || latestMarked.current === latest.id) return;
      latestMarked.current = latest.id;
      request(`${roomPath(roomId)}/read`, { method: 'POST', body: { messageId: latest.id } })
        .catch(() => { if (latestMarked.current === latest.id) latestMarked.current = ''; });
    }
    mark();
    document.addEventListener('visibilitychange', mark);
    return () => document.removeEventListener('visibilitychange', mark);
  }, [roomId, latest, mobileOpen, request, user.id]);

  function stopTyping() {
    clearTimeout(typingTimer.current);
    if (typingRoom.current) socket.current?.volatile.emit('typing', { conversation: typingRoom.current, active: false });
    typingRoom.current = '';
    lastTyped.current = 0;
  }

  function openRoom(id) {
    stopTyping();
    atBottom.current = true;
    setAttachment(null);
    setError('');
    setRoomId(id);
    setMobileOpen(true);
  }

  function chatWith(room) {
    setRooms((value) => [room, ...value.filter((item) => item.id !== room.id)]);
    openRoom(room.id);
    setShowNew(false);
  }

  function edit(event) {
    setDrafts((value) => ({ ...value, [roomId]: event.target.value }));
    if (!event.target.value.trim()) return stopTyping();
    if (Date.now() - lastTyped.current > 800) {
      typingRoom.current = roomId;
      lastTyped.current = Date.now();
      socket.current?.volatile.emit('typing', { conversation: roomId, active: true });
    }
    clearTimeout(typingTimer.current);
    typingTimer.current = setTimeout(stopTyping, 1400);
  }

  function pick(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) { setError('Images can be up to 5 MB.'); return; }
    setAttachment(file);
    setError('');
  }

  async function send(event) {
    event?.preventDefault();
    const text = draft.trim();
    if ((!text && !attachment) || sending || !roomId) return;
    const file = attachment;
    const last = retry.current;
    const clientId = last?.roomId === roomId && last?.text === text && last?.file === file ? last.clientId : crypto.randomUUID();
    retry.current = { roomId, text, file, clientId };
    let body = { text, clientId };
    if (file) {
      body = new FormData();
      body.append('clientId', clientId);
      body.append('text', text);
      body.append('image', file);
    }
    setSending(true);
    setError('');
    stopTyping();
    try {
      const { message } = await request(`${roomPath(roomId)}/messages`, { method: 'POST', body });
      updateThread(message);
      retry.current = null;
      setDrafts((value) => value[roomId] === draft ? { ...value, [roomId]: '' } : value);
      setAttachment((value) => value === file ? null : value);
    } catch (failure) { setError(`${failure.message} Your draft is still here.`); }
    finally { setSending(false); }
  }

  async function earlier() {
    if (!messages.length || paging[roomId]?.busy) return;
    const id = roomId;
    setPaging((value) => ({ ...value, [id]: { ...value[id], busy: true } }));
    try {
      const data = await request(`${roomPath(id)}/messages?before=${encodeURIComponent(messages[0].id)}`);
      if (scroll.current?.dataset.room === id) scrollAnchor.current = scroll.current.scrollHeight - scroll.current.scrollTop;
      setThreads((value) => ({ ...value, [id]: mergeMessages(value[id] || [], data.messages) }));
      setPaging((value) => ({ ...value, [id]: { more: data.hasMore, old: true } }));
    } catch (failure) {
      setError(failure.message);
      setPaging((value) => ({ ...value, [id]: { more: true, old: value[id]?.old } }));
    }
  }

  const filtered = rooms.filter((room) => `${room.peer.name} ${room.last?.text || ''}`.toLowerCase().includes(search.trim().toLowerCase()));

  return <main className={`workspace ${mobileOpen ? 'thread-open' : ''}`}>
    <aside className="sidebar" aria-label="Conversations">
      <div className="side-brand"><Wordmark /></div>
      <div className="side-title"><h1>Messages</h1><button className="primary square" aria-label="New message" title="New message" onClick={() => setShowNew(true)}><Plus size={22} /></button></div>
      <label className="search side-search"><Search size={17} /><input aria-label="Search conversations" placeholder="Search messages" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
      <nav className="rooms" aria-label="Message threads">
        {filtered.map((room) => <button key={room.id} className={`room ${room.id === roomId ? 'selected' : ''}`} aria-current={room.id === roomId ? 'true' : undefined} onClick={() => openRoom(room.id)}>
          <Avatar user={room.peer} online={room.online} /><span className="room-copy"><span className="room-name">{room.peer.name}</span><span className="room-preview">{room.last ? `${room.last.sender === user.id ? 'You: ' : ''}${room.last.text || 'Image'}` : 'New conversation'}</span></span>
          <span className="room-meta">{room.last && <time>{day(room.last.createdAt) === day(Date.now()) ? timeLabel.format(new Date(room.last.createdAt)) : dateLabel.format(new Date(room.last.createdAt))}</time>}{room.unread && <i aria-label="Unread" />}</span>
        </button>)}
        {!filtered.length && <p className="sidebar-empty">{loading ? 'Loading conversations…' : search ? 'No conversations match.' : 'Your conversations will appear here.'}</p>}
      </nav>
      <div className="profile"><Avatar user={user} size="small" /><div><strong>{user.name}</strong><span>{connected ? 'Online' : 'Connecting…'}</span></div><button className="icon-button" title="Sign out" aria-label="Sign out" onClick={onLogout}><LogOut size={19} /></button></div>
    </aside>

    <section className="chat" aria-label={selected ? `Chat with ${selected.peer.name}` : 'Messages'}>
      {selected ? <>
        <header className="chat-header"><button className="icon-button mobile-back" onClick={() => { stopTyping(); setMobileOpen(false); }} aria-label="Back to messages"><ArrowLeft size={21} /></button><Avatar user={selected.peer} online={selected.online} /><div><h2>{selected.peer.name}</h2><p>{selected.online ? 'Online now' : 'Offline'}</p></div><span className={`connection ${connected ? 'live' : ''}`}><i />{connected ? 'Live' : 'Reconnecting'}</span></header>
        <div className="thread" ref={scroll} data-room={roomId} onScroll={(event) => { const region = event.currentTarget; atBottom.current = region.scrollHeight - region.scrollTop - region.clientHeight < 80; }}>
          {paging[roomId]?.more && <button className="secondary earlier" onClick={earlier} disabled={paging[roomId].busy}>{paging[roomId].busy ? 'Loading…' : 'Load earlier messages'}</button>}
          {!messages.length && <div className="thread-blank"><span><MessageCircle size={24} /></span><h3>Start the conversation</h3><p>Say hello to {selected.peer.name.split(' ')[0]}.</p></div>}
          {messages.map((message, index) => {
            const mine = message.sender === user.id;
            const previous = messages[index - 1];
            const newDay = !previous || day(previous.createdAt) !== day(message.createdAt);
            const seen = mine && selected.peerReadAt && new Date(selected.peerReadAt) >= new Date(message.createdAt);
            return <div key={message.id}>
              {newDay && <div className="day-divider"><span>{dayDisplay(message.createdAt)}</span></div>}
              <div className={`message ${mine ? 'mine' : ''}`}>
                {!mine && <Avatar user={selected.peer} size="tiny" />}
                <div className="message-body">
                  <div className="bubble">{message.image && <Attachment image={message.image} token={token} />}{message.text && <p>{message.text}</p>}</div>
                  <div className="message-time"><time dateTime={message.createdAt}>{timeLabel.format(new Date(message.createdAt))}</time>{mine && (seen ? <CheckCheck size={15} aria-label="Read" /> : <Check size={14} aria-label="Sent" />)}</div>
                </div>
              </div>
            </div>;
          })}
        </div>
        <footer className="chat-footer">
          {typing[roomId] && <p className="typing" aria-live="polite"><i />{selected.peer.name.split(' ')[0]} is typing…</p>}
          {error && <p className="error-text" role="alert">{error}</p>}
          {attachment && <div className="attached"><ImagePlus size={16} /><span>{attachment.name}</span><button className="icon-button" aria-label="Remove attachment" onClick={() => setAttachment(null)}><X size={16} /></button></div>}
          <form className="composer" onSubmit={send}>
            <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/gif,image/webp" onChange={pick} hidden />
            <button type="button" className="icon-button attach" aria-label="Attach an image" title="Attach an image" onClick={() => fileInput.current.click()}><ImagePlus size={21} /></button>
            <textarea rows="1" aria-label="Write a message" placeholder="Write a message…" value={draft} onChange={edit} maxLength={4000} onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) send(event); }} />
            <button className="primary square send" aria-label="Send message" title="Send message" disabled={sending || (!draft.trim() && !attachment)}><ArrowUp size={22} /></button>
          </form>
        </footer>
      </> : <div className="empty-chat"><span><MessageCircle size={36} /></span><h2>Your conversations</h2><p>Choose a conversation or start a new message.</p>{error && <p className="error-text" role="alert">{error}</p>}<button className="primary" onClick={() => setShowNew(true)}><Plus size={18} />New message</button></div>}
    </section>
    {showNew && <NewConversation request={request} onClose={() => setShowNew(false)} onSelect={chatWith} />}
  </main>;
}
