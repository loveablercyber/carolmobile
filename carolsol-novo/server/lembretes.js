// Lembretes: confirmação, 24h, 2h, retorno preventivo e pós-atendimento.
// Worker a cada 5 min processa a fila. Em WHATSAPP_MODE != producao as
// mensagens são registradas como simuladas, nunca enviadas.
import { query, queryUm, getConfig, registrarEvento } from './db.js';
import { enviarMensagemWhatsApp } from './whatsapp.js';
import {
  formatarDataHora, formatarDataExtenso, formatarDinheiro, formatarDuracao,
  instanteDeDataHoraLocal, dataLocalDe, somarDias,
} from './util.js';

const MAX_TENTATIVAS = 3;

async function inserirLembrete({ clienteId, agendamentoId = null, fichaId = null, tipo, quando, mensagem }, client = null) {
  const texto = `insert into lembretes (cliente_id, agendamento_id, ficha_id, tipo, agendado_para, mensagem)
                 values ($1,$2,$3,$4,$5,$6) returning id`;
  const params = [clienteId, agendamentoId, fichaId, tipo, quando, mensagem];
  if (client) return (await client.query(texto, params)).rows[0];
  return queryUm(texto, params);
}

// Agenda confirmação (imediata), 24h e 2h antes — só os que ainda fazem sentido.
export async function agendarLembretesDoAgendamento(agendamento, cliente, config, client = null) {
  const inicio = new Date(agendamento.inicio);
  const agora = new Date();
  const nome = cliente.nome.split(' ')[0];
  const servicoNome = agendamento.snapshot?.servico?.nome ?? 'seu atendimento';
  const quando = formatarDataHora(inicio);

  await inserirLembrete({
    clienteId: cliente.id, agendamentoId: agendamento.id, tipo: 'confirmacao', quando: agora,
    mensagem: `Oi, ${nome}! 💛 Seu agendamento na Carol Sol está confirmado:\n\n*${servicoNome}*\n📅 ${quando}\n⏱️ Duração aproximada: ${formatarDuracao(agendamento.duracao_min)}\n💰 Total: ${formatarDinheiro(agendamento.preco_total)}${Number(agendamento.sinal_valor) > 0 ? `\nSinal: ${formatarDinheiro(agendamento.sinal_valor)}` : ''}\n\nPrecisa remarcar ou cancelar? Responda *remarcar* ou *cancelar* aqui mesmo.`,
  }, client);

  const h24 = new Date(inicio.getTime() - 24 * 3600000);
  if (h24 > agora) {
    await inserirLembrete({
      clienteId: cliente.id, agendamentoId: agendamento.id, tipo: 'lembrete_24h', quando: h24,
      mensagem: `Oi, ${nome}! Passando para lembrar do seu horário amanhã na Carol Sol 💛\n\n*${servicoNome}*\n📅 ${quando}\n\nSe precisar remarcar, responda *remarcar*. Te esperamos!`,
    }, client);
  }
  const h2 = new Date(inicio.getTime() - 2 * 3600000);
  if (h2 > agora) {
    await inserirLembrete({
      clienteId: cliente.id, agendamentoId: agendamento.id, tipo: 'lembrete_2h', quando: h2,
      mensagem: `Oi, ${nome}! Seu horário na Carol Sol é daqui a pouquinho 💛\n\n*${servicoNome}*\n📅 ${quando}\n\nAté já! Se tiver algum imprevisto, responda aqui.`,
    }, client);
  }
}

// Pós-atendimento (dia seguinte, 10h) + retorno preventivo (retorno_dias - antecedência, 10h).
export async function agendarPosAtendimento({ agendamento, ficha, cliente, config }, client = null) {
  const dataAtendimento = dataLocalDe(agendamento.inicio);
  const nome = cliente.nome.split(' ')[0];
  const servicoNome = ficha.servico_nome;

  const posQuando = instanteDeDataHoraLocal(somarDias(dataAtendimento, 1), '10:00');
  await inserirLembrete({
    clienteId: cliente.id, agendamentoId: agendamento.id, fichaId: ficha.id,
    tipo: 'pos_atendimento', quando: posQuando,
    mensagem: `Oi, ${nome}! Como ficou seu cabelo depois do *${servicoNome}*? 💛\n\nConta pra gente: de 1 a 5, que nota você dá para o atendimento? É só responder com o número.\n\nSe algo não ficou como você queria, responde aqui que a Carol resolve com você.`,
  }, client);

  if (ficha.retorno_em) {
    const antecedencia = Number(config?.retorno_antecedencia_dias) || 7;
    const dataRetorno = typeof ficha.retorno_em === 'string' ? ficha.retorno_em.slice(0, 10) : dataLocalDe(ficha.retorno_em);
    const aviso = somarDias(dataRetorno, -antecedencia);
    const quando = instanteDeDataHoraLocal(aviso, '10:00');
    if (quando > new Date()) {
      await inserirLembrete({
        clienteId: cliente.id, agendamentoId: agendamento.id, fichaId: ficha.id,
        tipo: 'retorno', quando,
        mensagem: `Oi, ${nome}! Seu *${servicoNome}* está chegando na época da manutenção 💛\n\nO retorno ideal é até ${formatarDataExtenso(dataRetorno)}. Quer que eu já reserve um horário? Responda *agendar* e eu te mostro os horários livres.`,
      }, client);
    }
  }
}

export async function cancelarLembretesDoAgendamento(agendamentoId, client = null) {
  const texto = `update lembretes set status = 'cancelado'
                 where agendamento_id = $1 and status = 'pendente'`;
  if (client) return client.query(texto, [agendamentoId]);
  return query(texto, [agendamentoId]);
}

// Processa a fila de lembretes vencidos. Retorna contadores.
export async function processarFilaLembretes() {
  const config = await getConfig().catch(() => ({}));
  const vencidos = (await query(
    `select l.*, c.telefone, c.nome as cliente_nome
     from lembretes l join clientes c on c.id = l.cliente_id
     where l.status = 'pendente' and l.agendado_para <= now()
     order by l.agendado_para limit 50`)).rows;

  let enviados = 0, simulados = 0, falhas = 0;
  for (const lembrete of vencidos) {
    // Pós-atendimento com nota boa já registrada não precisa repetir; os demais seguem.
    try {
      const resultado = await enviarMensagemWhatsApp(lembrete.telefone, {
        texto: lembrete.mensagem,
        botoes: lembrete.tipo === 'confirmacao' || lembrete.tipo === 'lembrete_24h'
          ? [{ id: 'remarcar', titulo: 'Remarcar' }, { id: 'cancelar', titulo: 'Cancelar' }, { id: 'humano', titulo: 'Falar com a Carol' }]
          : lembrete.tipo === 'pos_atendimento'
            ? [{ id: 'nota_5', titulo: '⭐⭐⭐⭐⭐' }, { id: 'nota_4', titulo: '⭐⭐⭐⭐' }, { id: 'nota_3', titulo: '⭐⭐⭐' }]
            : lembrete.tipo === 'retorno'
              ? [{ id: 'agendar', titulo: 'Agendar retorno' }, { id: 'humano', titulo: 'Falar com a Carol' }]
              : undefined,
        referencia: `lembrete:${lembrete.id}`,
      });
      const status = resultado.simulado ? 'simulado' : 'enviado';
      await query('update lembretes set status = $1, enviado_em = now(), tentativas = tentativas + 1 where id = $2',
        [status, lembrete.id]);
      if (resultado.simulado) simulados++; else enviados++;
    } catch (err) {
      falhas++;
      const tentativas = (lembrete.tentativas ?? 0) + 1;
      await query('update lembretes set tentativas = $1, status = $2 where id = $3',
        [tentativas, tentativas >= MAX_TENTATIVAS ? 'falhou' : 'pendente', lembrete.id]);
      await registrarEvento('lembrete_falhou', lembrete.id, { erro: String(err.message ?? err).slice(0, 300) });
    }
  }
  return { processados: vencidos.length, enviados, simulados, falhas, configNome: config?.nome_salao ?? null };
}

let timer = null;
export function iniciarWorkerLembretes() {
  if (timer) return;
  const rodar = () => processarFilaLembretes().catch((err) => console.error('[lembretes]', err.message));
  rodar();
  timer = setInterval(rodar, 5 * 60000);
  timer.unref?.();
}

export function pararWorkerLembretes() {
  if (timer) clearInterval(timer);
  timer = null;
}
