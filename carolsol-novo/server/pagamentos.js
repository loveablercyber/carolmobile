// Pagamentos do sinal via Pix.
// PAYMENTS_MODE=simulado (padrão): Pix fictício, sinal_status='simulado_pago',
// tudo sinalizado como ambiente de teste. PAYMENTS_MODE=sumup: checkout Pix
// real da SumUp; a confirmação vem do webhook e é reverificada na API.
// Nenhuma chave é registrada em log.
import { query, queryUm, transacao, getConfig, registrarEvento } from './db.js';
import { agendarLembretesDoAgendamento } from './lembretes.js';
import { formatarDinheiro, ErroApi } from './util.js';

export function modoPagamentos() {
  return process.env.PAYMENTS_MODE === 'sumup' ? 'sumup' : 'simulado';
}

// Pix copia-e-cola fictício (formato EMV simplificado, claramente de teste).
// Exportado para a Loja reaproveitar o mesmo Pix simulado (PAYMENTS_MODE).
export function pixSimuladoTexto(valor, referencia) {
  return pixSimulado(valor, referencia);
}

function pixSimulado(valor, referencia) {
  const valorTxt = Number(valor).toFixed(2);
  return `00020126580014BR.GOV.BCB.PIX0136carolsol-teste-${referencia.slice(0, 8)}52040000530398654${String(valorTxt.length).padStart(2, '0')}${valorTxt}5802BR5913CAROL SOL6009SAO PAULO62070503***6304TESTE`;
}

export async function criarPixSinal(agendamentoId) {
  const agendamento = await queryUm('select * from agendamentos where id = $1', [agendamentoId]);
  if (!agendamento) throw new ErroApi('Agendamento não encontrado.', 404);
  if (Number(agendamento.sinal_valor) <= 0) throw new ErroApi('Este agendamento não exige sinal.');
  if (['pago', 'simulado_pago'].includes(agendamento.sinal_status)) {
    throw new ErroApi('O sinal deste agendamento já foi pago.');
  }
  if (agendamento.status !== 'aguardando_sinal') throw new ErroApi('Este agendamento não está aguardando sinal.');

  const modo = modoPagamentos();
  if (modo === 'simulado') {
    const pagamento = await queryUm(
      `insert into pagamentos (agendamento_id, provedor, referencia, valor, status, pix_copia_cola)
       values ($1,'simulado',$2,$3,'pendente',$4) returning *`,
      [agendamento.id, `sim-${agendamento.id}`, agendamento.sinal_valor, pixSimulado(agendamento.sinal_valor, agendamento.id)]);
    return {
      pagamento_id: pagamento.id, modo, ambiente_teste: true,
      valor: Number(pagamento.valor), pix_copia_cola: pagamento.pix_copia_cola,
      instrucao: 'Ambiente de teste: use o botão "Confirmar pagamento (teste)" para simular o Pix.',
    };
  }
  return criarPixSumUp(agendamento);
}

// Confirma o pagamento simulado (só existe em PAYMENTS_MODE=simulado).
export async function confirmarPagamentoSimulado(pagamentoId) {
  if (modoPagamentos() !== 'simulado') throw new ErroApi('Confirmação manual disponível apenas no modo de teste.', 403);
  const pagamento = await queryUm('select * from pagamentos where id = $1', [pagamentoId]);
  if (!pagamento || pagamento.provedor !== 'simulado') throw new ErroApi('Pagamento não encontrado.', 404);
  if (pagamento.status === 'pago') return { ja_pago: true };
  return marcarSinalPago(pagamento, 'simulado_pago');
}

async function marcarSinalPago(pagamento, sinalStatus) {
  const config = await getConfig();
  return transacao(async (client) => {
    await client.query(
      `update pagamentos set status = 'pago', pago_em = now() where id = $1`, [pagamento.id]);
    const r = await client.query(
      `update agendamentos set sinal_status = $1, status = 'confirmado'
       where id = $2 and status = 'aguardando_sinal' returning *`,
      [sinalStatus, pagamento.agendamento_id]);
    const agendamento = r.rows[0];
    if (!agendamento) throw new ErroApi('Agendamento não está mais aguardando sinal.', 409);
    const cliente = (await client.query('select * from clientes where id = $1', [agendamento.cliente_id])).rows[0];
    await agendarLembretesDoAgendamento(agendamento, cliente, config, client);
    await registrarEvento('sinal_pago', agendamento.id, { provedor: pagamento.provedor, valor: Number(pagamento.valor) }, client);
    return { agendamento, cliente };
  });
}

// --------------------------------------------------------------------- SumUp
function sumupBase() {
  return (process.env.SUMUP_API_BASE || 'https://api.sumup.com').replace(/\/$/, '');
}

async function sumupFetch(caminho, opcoes = {}) {
  const chave = process.env.SUMUP_API_KEY;
  if (!chave) throw new ErroApi('Pagamentos SumUp não configurados (SUMUP_API_KEY ausente).', 500);
  const resposta = await fetch(`${sumupBase()}${caminho}`, {
    ...opcoes,
    headers: { Authorization: `Bearer ${chave}`, 'Content-Type': 'application/json', ...(opcoes.headers ?? {}) },
  });
  const corpo = await resposta.json().catch(() => ({}));
  if (!resposta.ok) {
    throw new ErroApi(`SumUp recusou a operação (${resposta.status}). Tente novamente ou fale com a Carol.`, 502);
  }
  return corpo;
}

async function criarPixSumUp(agendamento) {
  const merchantCode = process.env.SUMUP_MERCHANT_CODE;
  if (!merchantCode) throw new ErroApi('Pagamentos SumUp não configurados (SUMUP_MERCHANT_CODE ausente).', 500);
  const cliente = await queryUm('select * from clientes where id = $1', [agendamento.cliente_id]);
  const referencia = `carolsol-${agendamento.id}`;
  const appUrl = String(process.env.APP_URL ?? '').replace(/\/$/, '');

  const checkout = await sumupFetch('/v0.1/checkouts', {
    method: 'POST',
    body: JSON.stringify({
      checkout_reference: referencia,
      amount: Number(agendamento.sinal_valor),
      currency: 'BRL',
      merchant_code: merchantCode,
      description: `Sinal de agendamento Carol Sol — ${agendamento.snapshot?.servico?.nome ?? 'atendimento'}`,
      return_url: `${appUrl}/webhook/sumup`,
    }),
  });

  const pix = await sumupFetch(`/v0.1/checkouts/${checkout.id}`, {
    method: 'PUT',
    body: JSON.stringify({
      payment_type: 'pix',
      personal_details: { first_name: cliente?.nome?.split(' ')[0] ?? 'Cliente', last_name: 'Carol Sol' },
    }),
  });

  const copiaCola = pix?.pix?.qr_code ?? pix?.qr_code ?? null;
  const pagamento = await queryUm(
    `insert into pagamentos (agendamento_id, provedor, referencia, valor, status, pix_copia_cola, dados)
     values ($1,'sumup',$2,$3,'pendente',$4,$5) returning *`,
    [agendamento.id, checkout.id, agendamento.sinal_valor, copiaCola,
     JSON.stringify({ checkout_reference: referencia, ambiente: process.env.SUMUP_ENVIRONMENT ?? 'producao' })]);
  return {
    pagamento_id: pagamento.id, modo: 'sumup', ambiente_teste: false,
    valor: Number(pagamento.valor), pix_copia_cola: copiaCola,
    instrucao: `Pague o Pix de ${formatarDinheiro(pagamento.valor)} para confirmar seu horário. A confirmação é automática.`,
  };
}

// Webhook SumUp: nunca confia no corpo — reconsulta o checkout na API.
export async function processarWebhookSumUp(corpo) {
  const checkoutId = corpo?.id ?? corpo?.checkout_id ?? corpo?.payload?.id;
  if (!checkoutId) return { ignorado: true };
  const pagamento = await queryUm(
    `select * from pagamentos where provedor = 'sumup' and referencia = $1 order by criado_em desc limit 1`,
    [String(checkoutId)]);
  if (!pagamento) return { ignorado: true };
  if (pagamento.status === 'pago') return { ja_pago: true };

  const checkout = await sumupFetch(`/v0.1/checkouts/${pagamento.referencia}`);
  const status = String(checkout.status ?? '').toUpperCase();
  if (status === 'PAID') return marcarSinalPago(pagamento, 'pago');
  if (status === 'FAILED') {
    await query(`update pagamentos set status = 'falhou' where id = $1`, [pagamento.id]);
    await registrarEvento('sinal_falhou', pagamento.agendamento_id, { provedor: 'sumup' });
  }
  return { status };
}
