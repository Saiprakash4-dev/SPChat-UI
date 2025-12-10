import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BrowserRouter as Router,
  Routes,
  Route,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import { Client } from '@stomp/stompjs';
import SockJS from 'sockjs-client';
import './App.css';

type Conversation = { id: string; title: string };
type ChatMessage = { id: string; conversationId: string; sender: string; content: string; timestamp: string };
type ConnectionState = 'disconnected' | 'connecting' | 'connected' | 'error';
type LandingChoice = 'join' | 'new';

const API_BASE = import.meta.env.VITE_API_BASE ?? 'http://localhost:8080';
const WS_URL = import.meta.env.VITE_WS_URL ?? `${API_BASE}/ws`;

const formatTime = (iso: string) =>
  new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

function AppShell() {
  const navigate = useNavigate();
  const location = useLocation();
  const isChat = location.pathname === '/chat';

  const [pendingName, setPendingName] = useState('');
  const [username, setUsername] = useState('');
  const [landingChoice, setLandingChoice] = useState<LandingChoice>('join');
  const [landingNewTitle, setLandingNewTitle] = useState('');
  const [selectedExisting, setSelectedExisting] = useState<string | null>(null);
  const [landingError, setLandingError] = useState<string | null>(null);

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selectedConversation, setSelectedConversation] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [messageDraft, setMessageDraft] = useState('');
  const [connectionState, setConnectionState] = useState<ConnectionState>('disconnected');
  const [alert, setAlert] = useState<string | null>(null);
  const stompRef = useRef<Client | null>(null);

  // Load conversations for landing selection
  useEffect(() => {
    const loadConversations = async () => {
      const response = await fetch(`${API_BASE}/api/conversations`);
      const payload: Conversation[] = await response.json();
      setConversations(payload);
      if (!selectedExisting && payload.length > 0) {
        setSelectedExisting(payload[0].id);
      }
    };
    loadConversations().catch(() => setLandingError('Unable to load conversations from backend.'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Guard: if user hits /chat without required info, send back
  useEffect(() => {
    if (isChat && (!username || !selectedConversation)) {
      navigate('/');
    }
  }, [isChat, username, selectedConversation, navigate]);

  // Load messages when in chat
  useEffect(() => {
    if (!isChat || !selectedConversation) return;
    const loadMessages = async () => {
      const response = await fetch(
        `${API_BASE}/api/conversations/${selectedConversation}/messages?limit=200`
      );
      const payload: ChatMessage[] = await response.json();
      setMessages(payload);
    };
    loadMessages().catch(() => setAlert('Unable to load messages.'));
  }, [selectedConversation, isChat]);

  // WebSocket subscription
  useEffect(() => {
    if (!isChat || !selectedConversation) return;

    const client = new Client({
      webSocketFactory: () => new SockJS(WS_URL),
      reconnectDelay: 5000,
      debug: () => {},
    });

    client.onConnect = () => {
      setConnectionState('connected');
      client.subscribe(`/topic/conversations/${selectedConversation}`, (frame) => {
        const incoming = JSON.parse(frame.body) as ChatMessage;
        setMessages((prev) => {
          const withoutDuplicates = prev.filter((m) => m.id !== incoming.id);
          return [...withoutDuplicates, incoming].sort(
            (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
          );
        });
      });
    };
    client.onStompError = () => setConnectionState('error');
    client.onWebSocketClose = () => setConnectionState('disconnected');

    setConnectionState('connecting');
    client.activate();
    stompRef.current = client;

    return () => {
      client.deactivate();
    };
  }, [selectedConversation, isChat]);

  const sendMessage = () => {
    const trimmed = messageDraft.trim();
    if (!selectedConversation || !trimmed) return;
    if (!username.trim()) {
      setAlert('Enter a display name before sending.');
      return;
    }

    const client = stompRef.current;
    if (!client || !client.connected) {
      setAlert('WebSocket is not connected.');
      return;
    }

    client.publish({
      destination: `/app/conversations/${selectedConversation}/send`,
      body: JSON.stringify({ sender: username.trim(), content: trimmed }),
    });
    setMessageDraft('');
  };

  const createConversation = async (title: string) => {
    const response = await fetch(`${API_BASE}/api/conversations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title }),
    });
    if (!response.ok) {
      throw new Error('Failed to create conversation');
    }
    const payload: Conversation = await response.json();
    setConversations((prev) => [...prev, payload]);
    return payload;
  };

  const enterChat = async () => {
    const trimmed = pendingName.trim();
    setLandingError(null);
    if (!trimmed) {
      setLandingError('Enter a display name.');
      return;
    }

    if (landingChoice === 'new') {
      const title = landingNewTitle.trim();
      if (!title) {
        setLandingError('Enter a conversation title.');
        return;
      }
      try {
        const newConv = await createConversation(title);
        setUsername(trimmed);
        setSelectedConversation(newConv.id);
        navigate('/chat');
      } catch (err) {
        setLandingError('Could not create conversation. Please try again.');
      }
      return;
    }

    if (!selectedExisting) {
      setLandingError('Select a conversation to join.');
      return;
    }

    setUsername(trimmed);
    setSelectedConversation(selectedExisting);
    navigate('/chat');
  };

  const connectionLabel = useMemo(() => {
    switch (connectionState) {
      case 'connected':
        return 'Live';
      case 'connecting':
        return 'Connecting...';
      case 'error':
        return 'Error';
      default:
        return 'Offline';
    }
  }, [connectionState]);

  const landingContent = (
    <div className="landing">
      <div className="landing-card">
        <div className="brand-row">
          <div className="brand-icon">✉</div>
          <div className="brand-name">SPChat</div>
        </div>
        <h1 className="landing-title">Jump into chat</h1>
        <p className="landing-subtitle">
          Choose how you want to join, then enter a display name to continue.
        </p>
        <div className="control-block">
          <label className="label">What would you like to do?</label>
          <div className="landing-options">
            <button
              type="button"
              className={`option ${landingChoice === 'join' ? 'option-active' : ''}`}
              onClick={() => setLandingChoice('join')}
            >
              Join existing conversation
            </button>
            <button
              type="button"
              className={`option ${landingChoice === 'new' ? 'option-active' : ''}`}
              onClick={() => setLandingChoice('new')}
            >
              Create a new conversation
            </button>
          </div>
        </div>
        <div className="control-block">
          <label className="label">Display name</label>
          <input
            className="input"
            placeholder="Jane Doe"
            value={pendingName}
            onChange={(e) => setPendingName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && enterChat()}
          />
        </div>
        {landingChoice === 'join' && (
          <div className="control-block">
            <label className="label">Pick a conversation</label>
            <select
              className="select"
              value={selectedExisting ?? ''}
              onChange={(e) => setSelectedExisting(e.target.value)}
            >
              {conversations.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
            {conversations.length === 0 && <div className="muted">No conversations available.</div>}
          </div>
        )}
        {landingChoice === 'new' && (
          <div className="control-block">
            <label className="label">Conversation title</label>
            <input
              className="input"
              placeholder="Team standup"
              value={landingNewTitle}
              onChange={(e) => setLandingNewTitle(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && enterChat()}
            />
          </div>
        )}
        {landingError && <div className="banner">{landingError}</div>}
        <div className="landing-actions">
          <button
            className="primary"
            onClick={enterChat}
            disabled={!pendingName.trim() || (landingChoice === 'join' && conversations.length === 0)}
          >
            Enter chat
          </button>
        </div>
      </div>
    </div>
  );

  const chatContent = (
    <div className="chat chat-full">
      <header className="chat-header">
        <div>
          <div className="chat-title">
            {conversations.find((c) => c.id === selectedConversation)?.title ?? 'Conversation'}
          </div>
          <div className="chat-subtitle">Signed in as {username} · SPChat</div>
        </div>
        <div className={`pill pill-${connectionState}`}>{connectionLabel}</div>
      </header>

      {alert && (
        <div className="banner" role="status">
          {alert}
          <button className="banner-close" onClick={() => setAlert(null)}>
            ×
          </button>
        </div>
      )}

      <section className="messages">
        {messages.map((msg) => {
          const isSelf = msg.sender === username.trim() && username.trim().length > 0;
          return (
            <div key={msg.id} className={`bubble ${isSelf ? 'self' : ''}`}>
              <div className="bubble-header">
                <span className="sender">{msg.sender}</span>
                <span className="time">{formatTime(msg.timestamp)}</span>
              </div>
              <div className="bubble-body">{msg.content}</div>
            </div>
          );
        })}
        {messages.length === 0 && <div className="muted">No messages yet.</div>}
      </section>

      <footer className="composer">
        <input
          className="input"
          placeholder="Type a message..."
          value={messageDraft}
          onChange={(e) => setMessageDraft(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && sendMessage()}
          disabled={!selectedConversation}
        />
        <button className="primary" onClick={sendMessage} disabled={!selectedConversation}>
          Send
        </button>
      </footer>
    </div>
  );

  return (
    <Routes>
      <Route path="/" element={landingContent} />
      <Route path="/chat" element={chatContent} />
    </Routes>
  );
}

function App() {
  return (
    <Router>
      <AppShell />
    </Router>
  );
}

export default App;
