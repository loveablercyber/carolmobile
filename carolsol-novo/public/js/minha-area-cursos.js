/* Invisible Academy — Minha área: Meus cursos (progresso, continuar, certificado).
   Roda junto de minha-area.js, como minha-area-loja.js. */
(function () {
  "use strict";
  var CS = window.CS;
  var carregado = false;
  var estado = { cursos: [] };

  function cardCurso(m) {
    var p = m.progresso || {};
    var titulo = m.curso ? m.curso.titulo : "Curso";
    var slug = m.curso ? m.curso.slug : "";
    var pendente = m.status === "aguardando_pagamento"
      ? '<p class="alerta alerta--aviso">Pagamento pendente (teste). <button type="button" class="btn btn--pequeno" data-pagar-matricula="' + CS.esc(m.id) + '">Simular pagamento</button></p>'
      : "";
    var cert = m.certificado && !m.certificado.revogado
      ? '<a class="btn btn--marrom" href="' + CS.esc(m.certificado.url) + '">Baixar / imprimir certificado</a>'
      : (m.certificado && m.certificado.revogado
        ? '<span class="etiqueta etiqueta--erro">Certificado revogado — fale com a Carol</span>' : "");
    var continuar = "";
    if (m.status === "ativa" || m.status === "concluida") {
      var destino = p.proxima_aula_id
        ? "/cursos/" + slug + "/aula/" + p.proxima_aula_id
        : "/cursos/" + slug;
      continuar = '<a class="btn" href="' + CS.esc(destino) + '">' +
        (m.status === "concluida" ? "Revisar o curso" : (p.aulas_concluidas > 0 ? "Continuar de onde parei" : "Começar o curso")) + "</a>";
    }
    var kit = m.com_kit && m.pedido_kit_id
      ? '<p class="texto-suave">Kit de materiais: pedido vinculado — acompanhe em Meus pedidos da loja, abaixo.</p>'
      : "";
    return '<article class="pedido-card"><div class="agendamento-card__topo"><div>' +
      "<h3>" + CS.esc(titulo) + "</h3>" +
      '<p class="texto-suave">' + CS.esc(m.status_rotulo) + " · " + (p.aulas_concluidas || 0) + " de " + (p.total_aulas || 0) + " aulas" +
      (p.proxima_aula_titulo && m.status === "ativa" ? "<br>Próxima aula: " + CS.esc(p.proxima_aula_titulo) : "") + "</p></div>" +
      '<span class="etiqueta ' + (m.status === "concluida" ? "etiqueta--ok" : m.status === "ativa" ? "etiqueta--cobre" : "etiqueta--aviso") + '">' + (p.percentual || 0) + "%</span></div>" +
      '<div class="progresso-curso"><div class="progresso-curso__trilha"><div class="progresso-curso__barra" style="width:' + (p.percentual || 0) + '%"></div></div></div>' +
      pendente + kit +
      '<div class="agendamento-card__acoes">' + continuar + cert +
      '<a class="btn btn--contorno" href="/cursos/' + CS.esc(slug) + '">Ver o curso</a></div></article>';
  }

  function render() {
    var el = CS.$("#meus-cursos");
    if (!el) return;
    if (!estado.cursos.length) {
      el.innerHTML = '<div class="vazio">Você ainda não tem cursos. <a href="/cursos">Conheça a Invisible Academy</a> — tem aula de demonstração gratuita em cada curso!</div>';
      return;
    }
    el.innerHTML = estado.cursos.map(cardCurso).join("");
    CS.$$("[data-pagar-matricula]", el).forEach(function (b) {
      b.addEventListener("click", function () {
        b.disabled = true;
        CS.api("/api/cursos/matriculas/" + encodeURIComponent(b.getAttribute("data-pagar-matricula")) + "/confirmar-teste", { method: "POST", body: {} })
          .then(function () { CS.toast("Pagamento confirmado! Curso liberado."); carregarCursos(); })
          .catch(function (e) { b.disabled = false; CS.toast(e.message, "erro"); });
      });
    });
  }

  function carregarCursos() {
    return CS.api("/api/cursos/meus-cursos").then(function (raw) {
      estado.cursos = CS.asArray(raw && (raw.cursos || raw));
      render();
    }).catch(function (e) {
      var el = CS.$("#meus-cursos");
      if (el && e.status !== 401) el.innerHTML = CS.erroHTML(e.message, true);
      if (el) CS.ligarRetry(el, carregarCursos);
    });
  }

  function carregar() {
    if (carregado) return;
    carregado = true;
    carregarCursos();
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
