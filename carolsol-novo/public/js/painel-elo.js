/* Projeto Elo — Painel da Carol: triagem, solicitações e transparência.
   Expõe window.PainelElo.carregar(), chamado por painel.js. */
(function () {
  "use strict";
  var CS = window.CS;

  var ROTULOS_DOACAO = {
    recebida: ["Recebida", "etiqueta--aviso"], em_triagem: ["Em triagem", "etiqueta--cobre"],
    aprovada: ["Aprovada", "etiqueta--ok"], em_preparo: ["Em preparo", "etiqueta--cobre"],
    entregue: ["Entregue", "etiqueta--ok"], recusada: ["Recusada", "etiqueta--erro"]
  };
  var ROTULOS_SOLICITACAO = {
    recebida: ["Recebida", "etiqueta--aviso"], em_analise: ["Em análise", "etiqueta--cobre"],
    aprovada: ["Aprovada", "etiqueta--ok"], atendida: ["Atendida", "etiqueta--ok"],
    recusada: ["Recusada", "etiqueta--erro"]
  };
  var PROXIMO_ROTULO = {
    em_triagem: "Iniciar triagem", aprovada: "Aprovar", em_preparo: "Marcar em preparo",
    entregue: "Marcar entregue", em_analise: "Iniciar análise", atendida: "Marcar atendida"
  };

  function adminApi(caminho, opcoes) {
    return CS.api(caminho, opcoes).catch(function (e) {
      if (e && e.status === 401) { window.location.href = "/entrar"; return new Promise(function () {}); }
      throw e;
    });
  }

  function etiqueta(mapa, status) {
    var m = mapa[status] || [status || "—", ""];
    return '<span class="etiqueta ' + m[1] + '">' + CS.esc(m[0]) + "</span>";
  }

  function confirmar(btn, texto, fn) {
    if (!btn.getAttribute("data-confirmando")) {
      btn.setAttribute("data-confirmando", "1");
      btn.textContent = texto;
      setTimeout(function () { if (btn.isConnected) btn.removeAttribute("data-confirmando"); }, 5000);
      return;
    }
    fn();
  }

  function resumoHTML(resumo, mapa) {
    if (!resumo.length) return "";
    return '<div class="resumo-numeros">' + resumo.map(function (r) {
      return '<div class="numero-card"><strong>' + r.total + "</strong><span>" + CS.esc((mapa[r.status] || [r.status])[0]) + "</span></div>";
    }).join("") + "</div>";
  }

  /* ---------------- Doações ---------------- */
  function renderDoacoes(doacoes, resumo) {
    CS.$("#elo-doacoes-resumo").innerHTML = resumoHTML(resumo, ROTULOS_DOACAO);
    var el = CS.$("#elo-doacoes-lista");
    if (!doacoes.length) {
      el.innerHTML = '<div class="vazio">Nenhuma doação neste filtro.</div>';
      return;
    }
    el.innerHTML = '<div class="lista-itens">' + doacoes.map(function (d) {
      var acoes = "";
      if (d.proximo_status) {
        acoes += '<button type="button" class="btn btn--pequeno" data-doacao-avancar="' + CS.esc(d.id) + '" data-proximo="' + CS.esc(d.proximo_status) + '">' +
          CS.esc(PROXIMO_ROTULO[d.proximo_status] || "Avançar") + "</button>";
      }
      if (d.pode_recusar) {
        acoes += '<button type="button" class="btn btn--perigo btn--pequeno" data-doacao-recusar="' + CS.esc(d.id) + '">Recusar</button>';
      }
      return '<article class="item-linha"><div class="item-linha__corpo">' +
        "<h3>" + CS.esc(d.protocolo) + " · " + CS.esc(d.tipo_rotulo) + "</h3>" +
        '<p class="texto-suave">' + CS.esc(d.doadora_nome) + " · " + CS.esc(CS.fmtTelefone(d.doadora_whatsapp)) +
        (d.doadora_email ? " · " + CS.esc(d.doadora_email) : "") + " · " + CS.esc(CS.fmtDataHora(d.criada_em)) + "</p>" +
        "<p>" + etiqueta(ROTULOS_DOACAO, d.status) + "</p>" +
        (d.descricao ? "<p>" + CS.esc(d.descricao) + "</p>" : "") +
        (d.observacoes ? '<p class="texto-suave">Obs.: ' + CS.esc(d.observacoes) + "</p>" : "") +
        '</div><div class="item-linha__acoes">' + acoes + "</div></article>";
    }).join("") + "</div>";

    CS.$$("[data-doacao-avancar]", el).forEach(function (b) {
      b.addEventListener("click", function () {
        b.disabled = true;
        adminApi("/api/admin/elo/doacoes/" + encodeURIComponent(b.getAttribute("data-doacao-avancar")) + "/status", {
          method: "POST", body: { status: b.getAttribute("data-proximo") }
        }).then(function () { CS.toast("Doação atualizada! A doadora já vê a nova etapa."); carregarDoacoes(); })
          .catch(function (e) { b.disabled = false; CS.toast(e.message, "erro"); });
      });
    });
    CS.$$("[data-doacao-recusar]", el).forEach(function (b) {
      b.addEventListener("click", function () {
        confirmar(this, "Confirmar recusa?", function () {
          adminApi("/api/admin/elo/doacoes/" + encodeURIComponent(b.getAttribute("data-doacao-recusar")) + "/status", {
            method: "POST", body: { status: "recusada" }
          }).then(function () { CS.toast("Doação recusada."); carregarDoacoes(); })
            .catch(function (e) { CS.toast(e.message, "erro"); });
        });
      });
    });
  }

  function carregarDoacoes() {
    var filtro = CS.$("#elo-doacoes-filtro").value;
    var el = CS.$("#elo-doacoes-lista");
    el.innerHTML = CS.carregandoHTML("Carregando doações…");
    adminApi("/api/admin/elo/doacoes" + (filtro ? "?status=" + encodeURIComponent(filtro) : ""))
      .then(function (r) { renderDoacoes(CS.asArray(r.doacoes), CS.asArray(r.resumo)); })
      .catch(function (e) { el.innerHTML = CS.erroHTML(e.message, true); CS.ligarRetry(el, carregarDoacoes); });
  }
  CS.$("#elo-doacoes-filtro").addEventListener("change", carregarDoacoes);

  /* ---------------- Solicitações ---------------- */
  function renderSolicitacoes(solicitacoes, resumo) {
    CS.$("#elo-solicitacoes-resumo").innerHTML = resumoHTML(resumo, ROTULOS_SOLICITACAO);
    var el = CS.$("#elo-solicitacoes-lista");
    if (!solicitacoes.length) {
      el.innerHTML = '<div class="vazio">Nenhuma solicitação neste filtro.</div>';
      return;
    }
    el.innerHTML = '<div class="lista-itens">' + solicitacoes.map(function (s) {
      var acoes = "";
      if (s.proximo_status) {
        acoes += '<button type="button" class="btn btn--pequeno" data-sol-avancar="' + CS.esc(s.id) + '" data-proximo="' + CS.esc(s.proximo_status) + '">' +
          CS.esc(PROXIMO_ROTULO[s.proximo_status] || "Avançar") + "</button>";
      }
      if (s.pode_recusar) {
        acoes += '<button type="button" class="btn btn--perigo btn--pequeno" data-sol-recusar="' + CS.esc(s.id) + '">Recusar</button>';
      }
      return '<article class="item-linha"><div class="item-linha__corpo">' +
        "<h3>" + CS.esc(s.protocolo) + " · " + CS.esc(s.nome) + "</h3>" +
        '<p class="texto-suave">' + CS.esc(CS.fmtTelefone(s.whatsapp)) +
        (s.email ? " · " + CS.esc(s.email) : "") + " · " + CS.esc(CS.fmtDataHora(s.criada_em)) + "</p>" +
        "<p>" + etiqueta(ROTULOS_SOLICITACAO, s.status) + "</p>" +
        "<p>" + CS.esc(s.necessidade) + "</p>" +
        (s.observacoes ? '<p class="texto-suave">Obs.: ' + CS.esc(s.observacoes) + "</p>" : "") +
        '</div><div class="item-linha__acoes">' + acoes + "</div></article>";
    }).join("") + "</div>";

    CS.$$("[data-sol-avancar]", el).forEach(function (b) {
      b.addEventListener("click", function () {
        b.disabled = true;
        adminApi("/api/admin/elo/solicitacoes/" + encodeURIComponent(b.getAttribute("data-sol-avancar")) + "/status", {
          method: "POST", body: { status: b.getAttribute("data-proximo") }
        }).then(function () { CS.toast("Solicitação atualizada!"); carregarSolicitacoes(); })
          .catch(function (e) { b.disabled = false; CS.toast(e.message, "erro"); });
      });
    });
    CS.$$("[data-sol-recusar]", el).forEach(function (b) {
      b.addEventListener("click", function () {
        confirmar(this, "Confirmar recusa?", function () {
          adminApi("/api/admin/elo/solicitacoes/" + encodeURIComponent(b.getAttribute("data-sol-recusar")) + "/status", {
            method: "POST", body: { status: "recusada" }
          }).then(function () { CS.toast("Solicitação recusada."); carregarSolicitacoes(); })
            .catch(function (e) { CS.toast(e.message, "erro"); });
        });
      });
    });
  }

  function carregarSolicitacoes() {
    var filtro = CS.$("#elo-solicitacoes-filtro").value;
    var el = CS.$("#elo-solicitacoes-lista");
    el.innerHTML = CS.carregandoHTML("Carregando solicitações…");
    adminApi("/api/admin/elo/solicitacoes" + (filtro ? "?status=" + encodeURIComponent(filtro) : ""))
      .then(function (r) { renderSolicitacoes(CS.asArray(r.solicitacoes), CS.asArray(r.resumo)); })
      .catch(function (e) { el.innerHTML = CS.erroHTML(e.message, true); CS.ligarRetry(el, carregarSolicitacoes); });
  }
  CS.$("#elo-solicitacoes-filtro").addEventListener("change", carregarSolicitacoes);

  /* ---------------- Transparência ---------------- */
  function carregarTransparencia() {
    adminApi("/api/admin/elo/transparencia").then(function (r) {
      var t = r.transparencia || {};
      CS.$("#elo-tr-perucas").value = t.perucas_entregues != null ? t.perucas_entregues : "";
      CS.$("#elo-tr-mulheres").value = t.mulheres_atendidas != null ? t.mulheres_atendidas : "";
      CS.$("#elo-tr-parceiros").value = t.parceiros != null ? t.parceiros : "";
    }).catch(function () {});
  }

  CS.$("#btn-elo-transparencia").addEventListener("click", function () {
    var btn = this;
    btn.disabled = true;
    adminApi("/api/admin/elo/transparencia", {
      method: "PUT",
      body: {
        perucas_entregues: Number(CS.$("#elo-tr-perucas").value),
        mulheres_atendidas: Number(CS.$("#elo-tr-mulheres").value),
        parceiros: Number(CS.$("#elo-tr-parceiros").value)
      }
    }).then(function () {
      btn.disabled = false;
      CS.$("#elo-transparencia-erro").innerHTML = "";
      CS.toast("Transparência atualizada! A página do Elo já mostra os novos números.");
    }).catch(function (e) {
      btn.disabled = false;
      CS.$("#elo-transparencia-erro").innerHTML = CS.erroHTML(e.message, false);
    });
  });

  window.PainelElo = {
    carregar: function () {
      carregarDoacoes();
      carregarSolicitacoes();
      carregarTransparencia();
    }
  };
})();
