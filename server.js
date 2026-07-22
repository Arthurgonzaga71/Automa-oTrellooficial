// server.js
require('dotenv').config();
const express = require('express');
const axios = require('axios');
const cron = require('node-cron');

const app = express();
app.use(express.json());

// ==================== CONFIG ====================
const {
  PORT = 3000,
  TRELLO_KEY,
  TRELLO_TOKEN,
  BOARD_ID,
  TELEGRAM_TOKEN,
  TELEGRAM_CHAT_ID
} = process.env;

const TRELLO_API = 'https://api.trello.com/1';
const trello = (endpoint, method = 'GET', data = {}) => {
  const url = `${TRELLO_API}${endpoint}?key=${TRELLO_KEY}&token=${TRELLO_TOKEN}`;
  return axios({ method, url, data });
};

// ==================== TELEGRAM BOT ====================
const sendTelegram = async (message) => {
  if (!TELEGRAM_TOKEN || !TELEGRAM_CHAT_ID) return;
  try {
    await axios.post(`https://api.telegram.org/bot${TELEGRAM_TOKEN}/sendMessage`, {
      chat_id: TELEGRAM_CHAT_ID,
      text: message,
      parse_mode: 'HTML'
    });
  } catch (error) {
    console.error('❌ Telegram error:', error.message);
  }
};

// ==================== HELPERS ====================
const addLabel = async (cardId, color, name) => {
  const labels = { 
    green: 'Novo', 
    red: 'Em Atendimento', 
    blue: 'Desenvolvimento', 
    yellow: 'Cliente', 
    orange: 'Bloqueado', 
    purple: 'Interno' 
  };
  const labelId = await getOrCreateLabel(name || labels[color]);
  await trello(`/cards/${cardId}/idLabels`, 'POST', { value: labelId });
};

const removeLabel = async (cardId, labelName) => {
  const { data: card } = await trello(`/cards/${cardId}`);
  for (const label of card.labels) {
    if (label.name === labelName) {
      await trello(`/cards/${cardId}/idLabels/${label.id}`, 'DELETE');
    }
  }
};

const getOrCreateLabel = async (name) => {
  const { data: labels } = await trello(`/boards/${BOARD_ID}/labels`);
  let label = labels.find(l => l.name === name);
  if (!label) {
    const { data } = await trello(`/boards/${BOARD_ID}/labels`, 'POST', {
      name, color: 'blue'
    });
    label = data;
  }
  return label.id;
};

const updateCard = async (cardId, params) => {
  const url = `/cards/${cardId}?${new URLSearchParams(params).toString()}&key=${TRELLO_KEY}&token=${TRELLO_TOKEN}`;
  return await axios.put(`${TRELLO_API}${url}`);
};

const addComment = async (cardId, text) => {
  await trello(`/cards/${cardId}/actions/comments`, 'POST', { text });
};

const addChecklist = async (cardId, name, items) => {
  const { data } = await trello(`/cards/${cardId}/checklists`, 'POST', { name });
  for (const item of items) {
    await trello(`/checklists/${data.id}/checkItems`, 'POST', { name: item });
  }
};

// ==================== FUNÇÃO PARA PROCESSAR CARD ====================
async function processCardAction(cardId, cardName, listName, model) {
  const normalizedName = listName.trim().toUpperCase();
  
  console.log(`🔍 Processando lista: "${listName}" -> Normalizado: "${normalizedName}"`);

  switch (normalizedName) {
    case 'ENTRADA':
      await Promise.all([
        addLabel(cardId, 'green'),
        updateCard(cardId, { due: new Date(Date.now() + 10*24*60*60000).toISOString() }),
        addChecklist(cardId, 'Padrão', ['Tarefa 1', 'Tarefa 2', 'Tarefa 3']),
        addComment(cardId, '📥 Card criado com prazo de 10 dias'),
        updateCard(cardId, { cover: { color: ['green','blue','red','yellow','purple'][Math.floor(Math.random()*5)] } })
      ]);
      await sendTelegram(`📥 <b>Novo Card</b>\n\n📌 Nome: ${cardName}\n📅 Prazo: 10 dias\n🏷️ Etiqueta: Novo\n\n🔗 <a href="${model.shortUrl}">Ver no Trello</a>`);
      console.log(`✅ Card "${cardName}" processado em ENTRADA`);
      break;

    case 'PARA TRATAR HOJE':
      await Promise.all([
        updateCard(cardId, { due: new Date().toISOString() }),
        addComment(cardId, '🔥 Tratar hoje!')
      ]);
      await sendTelegram(`🔥 <b>Card para tratar hoje!</b>\n\n📌 Nome: ${cardName}\n📅 Vence: Hoje\n\n🔗 <a href="${model.shortUrl}">Ver no Trello</a>`);
      console.log(`✅ Card "${cardName}" processado em PARA TRATAR HOJE`);
      break;

    case 'EM ATENDIMENTO':
    case 'ESTOU TRATANDO':
      await Promise.all([
        removeLabel(cardId, 'Novo'),
        addLabel(cardId, 'red', 'Em Atendimento'),
        addComment(cardId, '🛠️ Em atendimento')
      ]);
      await sendTelegram(`🛠️ <b>Card em atendimento</b>\n\n📌 Nome: ${cardName}\n🏷️ Etiqueta: Em Atendimento\n\n🔗 <a href="${model.shortUrl}">Ver no Trello</a>`);
      console.log(`✅ Card "${cardName}" processado em EM ATENDIMENTO/ESTOU TRATANDO`);
      break;

    case 'COM DESENVOLVIMENTO':
      await Promise.all([
        addLabel(cardId, 'blue', 'Desenvolvimento'),
        addComment(cardId, '👨‍💻 Em desenvolvimento')
      ]);
      await sendTelegram(`👨‍💻 <b>Card em desenvolvimento</b>\n\n📌 Nome: ${cardName}\n🏷️ Etiqueta: Desenvolvimento\n\n🔗 <a href="${model.shortUrl}">Ver no Trello</a>`);
      console.log(`✅ Card "${cardName}" processado em COM DESENVOLVIMENTO`);
      break;

    case 'AGUARDANDO CLIENTE':
      await Promise.all([
        addLabel(cardId, 'yellow', 'Cliente'),
        addComment(cardId, '⏳ Aguardando cliente')
      ]);
      await sendTelegram(`⏳ <b>Card aguardando cliente</b>\n\n📌 Nome: ${cardName}\n🏷️ Etiqueta: Cliente\n\n🔗 <a href="${model.shortUrl}">Ver no Trello</a>`);
      console.log(`✅ Card "${cardName}" processado em AGUARDANDO CLIENTE`);
      break;

    case 'IMPEDIMENTOS':
      await Promise.all([
        addLabel(cardId, 'orange', 'Bloqueado'),
        addComment(cardId, '🚧 Bloqueado!')
      ]);
      await sendTelegram(`🚨 <b>ALERTA: Card Bloqueado!</b>\n\n📌 Nome: ${cardName}\n🏷️ Etiqueta: Bloqueado\n⚠️ Necessita atenção imediata!\n\n🔗 <a href="${model.shortUrl}">Ver no Trello</a>`);
      console.log(`✅ Card "${cardName}" processado em IMPEDIMENTOS`);
      break;

    case 'TAREFAS INTERNAS':
      await addLabel(cardId, 'purple', 'Interno');
      await sendTelegram(`📝 <b>Tarefa interna</b>\n\n📌 Nome: ${cardName}\n🏷️ Etiqueta: Interno\n\n🔗 <a href="${model.shortUrl}">Ver no Trello</a>`);
      console.log(`✅ Card "${cardName}" processado em TAREFAS INTERNAS`);
      break;

    case 'CONCLUÍDO':
      const { data: card } = await trello(`/cards/${cardId}`);
      if (card.checklists) {
        for (const list of card.checklists) {
          for (const item of list.checkItems) {
            await trello(`/cards/${cardId}/checklist/${list.id}/checkItem/${item.id}`, 'PUT', { state: 'complete' });
          }
        }
      }
      await addComment(cardId, '✅ Concluído!');
      await sendTelegram(`✅ <b>Card concluído!</b>\n\n📌 Nome: ${cardName}\n🎉 Todos os itens do checklist foram finalizados!\n\n🔗 <a href="${model.shortUrl}">Ver no Trello</a>`);
      console.log(`✅ Card "${cardName}" processado em CONCLUÍDO`);
      break;

    default:
      console.log(`ℹ️ Lista "${listName}" não reconhecida. Nenhuma ação executada.`);
  }
}

// ==================== WEBHOOK HANDLER ====================
app.post('/webhook', async (req, res) => {
  console.log('📥 Webhook recebido:', JSON.stringify(req.body, null, 2));
  res.status(200).send('OK');
  
  try {
    const data = req.body;
    if (data.callbackURL || !data.action) {
      console.log('✅ Webhook validado com sucesso!');
      return;
    }
    
    const action = data.action;
    const model = data.model;
    if (!action || !model) {
      console.log('⚠️ Webhook sem action ou model');
      return;
    }

    if (action.type === 'updateCard' && action.data && action.data.listAfter) {
      const cardId = model.id;
      const cardName = model.name || 'Card';
      const listName = action.data.listAfter.name || '';
      console.log(`📌 Processando card: ${cardName} | Lista: ${listName}`);
      await processCardAction(cardId, cardName, listName, model);
    } else {
      console.log(`ℹ️ Ação ignorada: ${action.type}`);
    }
  } catch (error) {
    console.error('❌ Webhook error:', error.message);
    await sendTelegram(`❌ <b>Erro no webhook</b>\n\nErro: ${error.message}`);
  }
});

// ==================== ROUTES ====================
app.get('/', (req, res) => res.send('🤖 Trello Webhook Automation - @ArthurTrelloBot'));

app.get('/health', (req, res) => res.sendStatus(200));

app.post('/test-notification', async (req, res) => {
  await sendTelegram(`🧪 <b>Teste de notificação</b>\n\n✅ Bot funcionando perfeitamente!\n📌 Chat ID: ${TELEGRAM_CHAT_ID}\n🤖 @ArthurTrelloBot`);
  res.json({ success: true, message: 'Notificação enviada com sucesso!' });
});

// ==================== CRON ====================
cron.schedule('0 8 * * *', async () => {
  try {
    const { data: cards } = await trello(`/boards/${BOARD_ID}/cards`);
    const now = new Date();
    let report = `📊 <b>Relatório Diário - ${new Date().toLocaleDateString('pt-BR')}</b>\n\n`;
    
    const overdue = cards.filter(c => c.due && new Date(c.due) < now);
    if (overdue.length) {
      report += `🔴 <b>Vencidos:</b>\n`;
      overdue.forEach(c => report += `• ${c.name}\n`);
      report += `\n`;
    }

    const noMembers = cards.filter(c => !c.idMembers?.length);
    if (noMembers.length) {
      report += `👤 <b>Sem responsável:</b>\n`;
      noMembers.forEach(c => report += `• ${c.name}\n`);
      report += `\n`;
    }

    const stale = cards.filter(c => {
      const lastAction = new Date(c.dateLastActivity);
      return (now - lastAction) > 7*24*60*60000;
    });
    if (stale.length) {
      report += `⏳ <b>Parados há 7+ dias:</b>\n`;
      stale.forEach(c => report += `• ${c.name}\n`);
      report += `\n`;
    }

    if (!overdue.length && !noMembers.length && !stale.length) {
      report += `✅ Tudo em ordem!`;
    }

    await sendTelegram(report);
  } catch (error) {
    console.error('❌ Cron error:', error.message);
  }
});

// ==================== START ====================
app.listen(PORT, () => {
  console.log(`🚀 Server running on port ${PORT}`);
  console.log(`🤖 Bot: @ArthurTrelloBot`);
  console.log(`📌 Chat ID: ${TELEGRAM_CHAT_ID}`);
  console.log(`✅ Webhook: http://localhost:${PORT}/webhook`);
  console.log(`⏰ Alertas de prazo ativados!`);
  console.log(`📋 Listas reconhecidas:`);
  console.log(`   - Entrada`);
  console.log(`   - Para Tratar Hoje`);
  console.log(`   - Em Atendimento / ESTOU TRATANDO`);
  console.log(`   - Com Desenvolvimento`);
  console.log(`   - Aguardando Cliente`);
  console.log(`   - IMPEDIMENTOS`);
  console.log(`   - Tarefas Internas`);
  console.log(`   - Concluído`);
});