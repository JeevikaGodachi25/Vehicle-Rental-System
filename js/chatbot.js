import { escapeHtml } from './app.js';
import { chatAI } from './supabase.js';

function initHelpChatbot() {
  if (document.getElementById('vd-chatbot-fab')) return;

  const fab = document.createElement('button');
  fab.id = 'vd-chatbot-fab';
  fab.type = 'button';
  fab.className = 'chatbot-fab';
  fab.setAttribute('aria-label', 'Open Rental Help Assistant');
  fab.innerHTML = `
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
      <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
    </svg>
    <span>Rental Help</span>
  `;

  const panel = document.createElement('div');
  panel.id = 'vd-chatbot-panel';
  panel.className = 'chatbot-panel';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'VeloceDrive Rental Help Assistant');
  panel.innerHTML = `
    <div class="chatbot-head">
      <div>
        <div style="font-weight:700;font-size:14px;">VeloceDrive Help Assistant</div>
        <div style="font-size:12px;color:#cbd5e1;">Policies, booking steps &amp; status help</div>
      </div>
      <button type="button" id="vd-chat-close" aria-label="Close Help Assistant" style="background:transparent;border:none;color:#fff;cursor:pointer;padding:4px;">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
      </button>
    </div>
    <div class="chatbot-messages" id="vd-chat-messages">
      <div class="chat-msg assistant">Hello! Ask me about how to book a vehicle, cancellation rules, security deposits, required documents, or checking your booking status.</div>
    </div>
    <div style="display:flex;gap:6px;padding:8px 12px;border-top:1px solid var(--border);background:var(--surface);overflow-x:auto;">
      <button type="button" class="btn btn-outline btn-sm chat-quick" data-q="How do I book a vehicle?">How to book</button>
      <button type="button" class="btn btn-outline btn-sm chat-quick" data-q="What is the cancellation policy?">Cancellation</button>
      <button type="button" class="btn btn-outline btn-sm chat-quick" data-q="What is the status of my booking?">Booking status</button>
    </div>
    <form class="chatbot-form" id="vd-chat-form">
      <input type="text" class="form-control" id="vd-chat-input" placeholder="Ask about rental policies..." required style="min-height:40px;" />
      <button type="submit" class="btn btn-primary btn-sm" id="vd-chat-send">Send</button>
    </form>
  `;

  document.body.appendChild(fab);
  document.body.appendChild(panel);

  const messagesEl = panel.querySelector('#vd-chat-messages');
  const formEl = panel.querySelector('#vd-chat-form');
  const inputEl = panel.querySelector('#vd-chat-input');
  const sendBtn = panel.querySelector('#vd-chat-send');
  const history = [];

  fab.addEventListener('click', () => {
    panel.classList.toggle('open');
    if (panel.classList.contains('open')) inputEl.focus();
  });
  panel.querySelector('#vd-chat-close').addEventListener('click', () => panel.classList.remove('open'));

  async function sendMessage(text) {
    if (!text) return;
    const userBubble = document.createElement('div');
    userBubble.className = 'chat-msg user';
    userBubble.textContent = text;
    messagesEl.appendChild(userBubble);
    messagesEl.scrollTop = messagesEl.scrollHeight;

    const typing = document.createElement('div');
    typing.className = 'chat-msg assistant';
    typing.textContent = 'Checking policy details...';
    messagesEl.appendChild(typing);
    messagesEl.scrollTop = messagesEl.scrollHeight;
    sendBtn.disabled = true;

    try {
      const res = await chatAI(text, history);
      typing.innerHTML = escapeHtml(res.reply);
      history.push({ role: 'user', content: text });
      history.push({ role: 'assistant', content: res.reply });
    } catch (err) {
      typing.textContent = err.message || 'Unable to reach assistant right now. Please try again.';
    } finally {
      sendBtn.disabled = false;
      messagesEl.scrollTop = messagesEl.scrollHeight;
    }
  }

  formEl.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = inputEl.value.trim();
    if (!text) return;
    inputEl.value = '';
    sendMessage(text);
  });

  panel.querySelectorAll('.chat-quick').forEach((btn) => {
    btn.addEventListener('click', () => {
      sendMessage(btn.getAttribute('data-q'));
    });
  });
}

document.addEventListener('DOMContentLoaded', () => {
  initHelpChatbot();
});
