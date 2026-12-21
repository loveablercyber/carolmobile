/* Projeto Elo — Minha área: acompanhamento das doações e solicitações. */
(function () {
  "use strict";
  var CS = window.CS;
  var carregado = false;

  function etiqueta(status) {
    var mapa = {
      recebida: "etiqueta--aviso", em_triagem: "etiqueta--cobre", em_analise: "etiqueta--cobre",
      aprovada: "etiqueta--ok", em_preparo: "etiqueta--cobre", entregue: "etiqueta--ok",
      atendida: "etiqueta--ok", recusada: "etiqueta--erro"
    };
    return mapa[status] || "";
  }

  function cardDoacao(d) {
    return '<article class="pedido-card"><div class="agendamento-card__topo"><div>' +
      "<h3>Doação " + CS.esc(d.protocolo) + "</h3>" +
      '<p class="texto-suave">' + CS.esc(d.tipo_rotulo) + " · registrada em " + CS.esc(CS.fmtDataHora(d.criada_em)) + "</p></div>" +
      '<span class="etiqueta ' + etiqueta(d.status) + '">' + CS.esc(d.status_rotulo) + "</span></div>" +
      (d.descricao ? "<p>" + CS.esc(d.descricao) + "</p>" : "") +
      '<p class="texto-suave">Última atualização: ' + CS.esc(CS.fmtDataHora(d.atualizado_em)) + "</p></article>";
  }

  function cardSolicitacao(s) {
    return '<article class="pedido-card"><div class="agendamento-card__topo"><div>' +
      "<h3>Solicitação " + CS.esc(s.protocolo) + "</h3>" +
      '<p class="texto-suave">Registrada em ' + CS.esc(CS.fmtDataHora(s.criada_em)) + "</p></div>" +
      '<span class="etiqueta ' + etiqueta(s.status) + '">' + CS.esc(s.status_rotulo) + "</span></div>" +
      "<p>" + CS.esc(s.necessidade) + "</p>" +
      '<p class="texto-suave">Última atualização: ' + CS.esc(CS.fmtDataHora(s.atualizado_em)) + "</p></article>";
  }

  function render(r) {
    var el = CS.$("#meu-elo");
    if (!el) return;
    var doacoes = CS.asArray(r && r.doacoes);
    var solicitacoes = CS.asArray(r && r.solicitacoes);
    if (!doacoes.length && !solicitacoes.length) {
      el.innerHTML = '<div class="vazio">Você ainda não tem registros no Projeto Elo. <a href="/elo">Doe ou solicite aqui</a> — cada registro ganha um protocolo para acompanhar.</div>';
      return;
    }
    el.innerHTML =
      (doacoes.length ? "<h3>Minhas doações</h3>" + doacoes.map(cardDoacao).join("") : "") +
      (solicitacoes.length ? "<h3>Minhas solicitações</h3>" + solicitacoes.map(cardSolicitacao).join("") : "") +
      '<p class="mt-2"><a class="btn btn--contorno" href="/elo">Ir ao Projeto Elo</a></p>';
  }

  function carregarElo() {
    return CS.api("/api/elo/meu-elo").then(render).catch(function (e) {
      var el = CS.$("#meu-elo");
      if (el && e.status !== 401) el.innerHTML = CS.erroHTML(e.message, true);
      if (el) CS.ligarRetry(el, carregarElo);
    });
  }

  function carregar() {
    if (carregado) return;
    carregado = true;
    carregarElo();
  }

  function areaVisivel() {
    var area = CS.$("#area-cliente");
    return area && !area.classList.contains("oculto");
  }

  if (areaVisivel()) carregar();
  var observador = new MutationObserver(function () {
    if (areaVisivel()) carregar();
    else carregado = false;
  });
  var areaCliente = CS.$("#area-cliente");
  if (areaCliente) observador.observe(areaCliente, { attributes: true, attributeFilter: ["class"] });
  setTimeout(function () { if (areaVisivel()) carregar(); }, 1500);
})();
