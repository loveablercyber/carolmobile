// Lista de espera automática (Etapa 4): quando um agendamento é cancelado
// ou remarcado liberando horário, a primeira cliente compatível da fila
// recebe a oferta da vaga (expiração de 2h). A mensagem de WhatsApp é
// REGISTRADA (evento + oferta) e nunca enviada nesta fase de teste —
// a cliente aceita em 1 toque na Minha área. Sem import de agenda.js
// (evita ciclo): quem aceita a oferta é receita.js, via criarAgendamento.
import { registrarEvento } from './db.js';
import { validarSelecao } from './catalogo.js';
import { slotsLivres } from './precos.js';
import { vagaCompativel } from './receita-precos.js';
import { dataLocalDe, formatarDataHora } from './util.js';

async function ocupadosDoDiaTx(client, data) {
  const r = await client.query(
    `select inicio, fim from agendamentos
     where status in ('confirmado','aguardando_sinal')
       and inicio < ($1::date + interval '1 day')::timestamptz
       and fim > ($1::date)::timestamptz`, [data]);
  return r.rows.map((l) => ({ inicio: new Date(l.inicio), fim: new Date(l.fim) }));
}

// Duração total que a entrada da espera ocuparia (mesmo motor do agendamento).
export async function duracaoDaEspera(espera, config) {
  const selecao = espera.selecao ?? {};
  const validada = await validarSelecao(espera.servico_id, {
    grade: selecao.grade ?? null,
    ajuste_id: selecao.ajuste_id ?? null,
    opcionais: selecao.opcionais ?? [],
  });
  if (validada.servico.precisa_avaliacao) {
    return { duracaoMin: Number(config.avaliacao_duracao_min) || 15, servico: validada.servico };
  }
  return { duracaoMin: validada.calculo.duracaoMin, servico: validada.servico };
}

// Expira ofertas vencidas e devolve as esperas para a fila.
export async function expirarOfertasVencidas(client) {
  const vencidas = (await client.query(
    `update espera_ofertas set status = 'expirada', respondida_em = now()
     where status = 'pendente' and expira_em <= now() returning espera_id`)).rows;
  for (const v of vencidas) {
    await client.query(
      `update lista_espera set status = 'aguardando', atualizado_em = now()
       where id = $1 and status = 'ofertada'`, [v.espera_id]);
    await registrarEvento('espera_oferta_expirada', v.espera_id, {}, client);
  }
  return vencidas.length;
}

// Oferece a vaga liberada à primeira espera compatível (FIFO).
// agendamentoLiberado: linha do agendamento cancelado/remarcado (antes da mudança).
export async function oferecerVagaLiberada(client, { agendamentoLiberado, inicioLiberado, duracaoLiberadaMin, config }) {
  const inicio = new Date(inicioLiberado);
  if (Number.isNaN(inicio.getTime()) || inicio.getTime() <= Date.now()) return null;
  await expirarOfertasVencidas(client);

  const horasOferta = Number(config.espera_oferta_horas) || 2;
  const expiraEm = new Date(Math.min(Date.now() + horasOferta * 3600000, inicio.getTime()));
  if (expiraEm.getTime() <= Date.now() + 60000) return null; // vaga imediata demais p/ ofertar

  const candidatos = (await client.query(
    `select e.*, c.nome as cliente_nome, c.telefone as cliente_telefone
     from lista_espera e join clientes c on c.id = e.cliente_id
     where e.status = 'aguardando' order by e.criada_em asc limit 50`)).rows;
  if (!candidatos.length) return null;

  const data = dataLocalDe(inicio);
  const ocupados = await ocupadosDoDiaTx(client, data);

  for (const espera of candidatos) {
    let duracaoMin;
    let servico;
    try {
      ({ duracaoMin, servico } = await duracaoDaEspera(espera, config));
    } catch {
      continue; // seleção inválida (serviço mudou): pula sem travar a fila
    }
    if (!vagaCompativel({ espera, duracaoNecessariaMin: duracaoMin, inicioLiberado: inicio, duracaoLiberadaMin })) {
      continue;
    }
    const livres = slotsLivres({ data, duracaoMin, ocupados, config });
    if (!livres.some((s) => s.inicio.getTime() === inicio.getTime())) continue;

    const primeiroNome = String(espera.cliente_nome ?? '').split(' ')[0];
    const mensagem =
      `Oi, ${primeiroNome}! 💛 Abriu um horário para *${servico.nome}*: ${formatarDataHora(inicio)}.\n\n` +
      `Você está na lista de espera e essa vaga é sua por ${horasOferta}h. ` +
      `Entre na sua área no site e toque em "Aceitar horário" para garantir: é 1 toque.`;
    const oferta = (await client.query(
      `insert into espera_ofertas (espera_id, agendamento_liberado_id, inicio, duracao_min, expira_em, mensagem)
       values ($1,$2,$3,$4,$5,$6) returning *`,
      [espera.id, agendamentoLiberado?.id ?? null, inicio, duracaoMin, expiraEm, mensagem])).rows[0];
    await client.query(
      `update lista_espera set status = 'ofertada', atualizado_em = now() where id = $1`, [espera.id]);
    await registrarEvento('espera_oferta', espera.id, {
      oferta_id: oferta.id, inicio: inicio.toISOString(), expira_em: expiraEm.toISOString(),
      servico: servico.codigo, agendamento_liberado_id: agendamentoLiberado?.id ?? null,
    }, client);
    // WhatsApp em modo teste: mensagem registrada, nunca enviada.
    await registrarEvento('whatsapp_simulado', espera.id, {
      telefone: espera.cliente_telefone, texto: mensagem, referencia: `espera_oferta:${oferta.id}`,
    }, client);
    return oferta;
  }
  return null;
}
