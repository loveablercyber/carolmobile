/* CarolSol Novo — Minha área: plano, pacotes e lista de espera (Etapa 4)
   Créditos/saldos, faturas simuladas e ofertas da espera em 1 toque. */
(function () {
  "use strict";
  var CS = window.CS;

  function rotuloPeriodo(p) {
    return { manha: "manhã", tarde: "tarde", noite: "noite", qualquer: "qualquer horário" }[p] || p;
  }

  function assinaturaHTML(a) {
    var creditos = (a.creditos || []).map(function (c) {
      return "<li><strong>" + CS.esc(c.servico_nome) + ":</strong> " + c.restantes + " de " + c.total +
        " crédito(s) restante(s) neste ciclo</li>";
    }).join("");
    var faturasPendentes = (a.faturas || []).filter(function (f) { return f.status === "pendente"; });
    var faturas = faturasPendentes.map(function (f) {
      return '<div class="pix-caixa"><h3>Mensalidade pendente — ' + CS.fmtBRL(f.valor) + "</h3>" +
        "<p>Vencimento: " + CS.esc(CS.fmtDataHora(f.vencimento)) + ". " +
        (a.status === "inadimplente" ? "Seus benefícios ficam pausados até o pagamento." : "") + "</p>" +
        '<p class="aviso-teste">Ambiente de teste — nenhum valor real será cobrado.</p>' +
        (f.pix_copia_cola ? "<p>Copie o código Pix:</p><code>" + CS.esc(f.pix_copia_cola) + "</code>" : "") +
        '<p class="mt-2"><button type="button" class="btn btn--bloco" data-pagar-fatura="' + CS.esc(a.id) + '">Confirmar pagamento (teste)</button></p></div>';
    }).join("");
    return '<article class="card" style="margin-bottom:14px"><h3>' + CS.esc(a.plano_nome) + "</h3>" +
      '<p class="card__preco">' + CS.fmtBRL(a.mensalidade) + ' <small>/mês · ' + CS.esc(a.status_rotulo) + "</small></p>" +
      (a.proximo_vencimento ? '<p class="texto-suave">Próximo vencimento: ' + CS.esc(CS.fmtDataHora(a.proximo_vencimento)) + "</p>" : "") +
      (a.desconto_extras_pct > 0 ? '<p class="texto-suave">Desconto de ' + a.desconto_extras_pct + "% nos extras (opcionais).</p>" : "") +
      (creditos ? "<ul>" + creditos + "</ul>" : '<p class="texto-suave">Créditos aparecem aqui após a ativação do plano.</p>') +
      faturas +
      '<p><a class="btn btn--contorno" href="/agendar">Agendar usando meu crédito</a></p></article>';
  }

  function pacoteHTML(c) {
    var saldos = (c.saldos || []).map(function (s) {
      return "<li><strong>" + CS.esc(s.servico_nome) + ":</strong> " + s.restantes + " de " + s.total + " restante(s)</li>";
    }).join("");
    var pagar = c.status === "aguardando_pagamento"
      ? '<div class="pix-caixa"><h3>Ative seu pacote — ' + CS.fmtBRL(c.preco_pago) + "</h3>" +
        '<p class="aviso-teste">Ambiente de teste — nenhum valor real será cobrado.</p>' +
        (c.pix_copia_cola ? "<p>Copie o código Pix:</p><code>" + CS.esc(c.pix_copia_cola) + "</code>" : "") +
        '<p class="mt-2"><button type="button" class="btn btn--bloco" data-pagar-pacote="' + CS.esc(c.id) + '">Confirmar pagamento (teste)</button></p></div>'
      : "";
    return '<article class="card" style="margin-bottom:14px"><h3>' + CS.esc(c.pacote_nome) + "</h3>" +
      '<p class="card__preco">' + CS.fmtBRL(c.preco_pago) + ' <small>· ' + CS.esc(c.status_rotulo) + "</small></p>" +
      (c.validade_ate ? '<p class="texto-suave">Válido até ' + CS.esc(CS.fmtDataHora(c.validade_ate)) + "</p>" : "") +
      (saldos ? "<ul>" + saldos + "</ul>" : "") + pagar +
      (c.status === "ativa" ? '<p><a class="btn btn--contorno" href="/agendar">Agendar usando meu saldo</a></p>' : "") +
      "</article>";
  }

  function esperaHTML(e) {
    var ofertas = (e.ofertas || []).map(function (o) {
      return '<div class="alerta alerta--ok" role="status"><strong>Abriu um horário para você!</strong> ' +
        CS.esc(e.servico_nome) + " — " + CS.esc(CS.fmtDataHora(o.inicio)) + ". " +
        "A vaga é sua até " + CS.esc(CS.fmtDataHora(o.expira_em)) + "." +
        '<p class="mt-2"><button type="button" class="btn" data-aceitar-oferta="' + CS.esc(o.id) + '">Aceitar horário</button> ' +
        '<button type="button" class="btn btn--contorno" data-recusar-oferta="' + CS.esc(o.id) + '">Agora não</button></p></div>';
    }).join("");
    return '<article class="card" style="margin-bottom:14px"><h3>' + CS.esc(e.servico_nome) + "</h3>" +
      '<p class="texto-suave">Preferência: ' + CS.esc(rotuloPeriodo(e.periodo_preferencia)) +
      (e.data_preferencia ? " · dia " + CS.esc(CS.fmtData(e.data_preferencia + "T12:00:00-03:00")) : "") +
      " · " + (e.status === "ofertada" ? "vaga ofertada para você" : "aguardando vaga") + "</p>" +
      ofertas +
      '<p><button type="button" class="btn btn--contorno btn--pequeno" data-cancelar-espera="' + CS.esc(e.id) + '">Sair da lista de espera</button></p></article>';
  }

  function carregarReceita() {
    var elReceita = CS.$("#minha-receita");
    var elEspera = CS.$("#minha-espera");
    var elOfertas = CS.$("#ofertas-espera");
    if (!elReceita) return;
    CS.api("/api/receita/minha").then(function (resp) {
      var assinaturas = resp.assinaturas || [];
      var pacotes = resp.pacotes || [];
      var esperas = resp.esperas || [];

      var ofertasPendentes = esperas.filter(function (e) { return (e.ofertas || []).length; });
      elOfertas.innerHTML = ofertasPendentes.length
        ? ofertasPendentes.map(function (e) {
            return e.ofertas.map(function (o) {
              return '<div class="alerta alerta--ok" role="status"><strong>Abriu um horário para você!</strong> ' +
                CS.esc(e.servico_nome) + " — " + CS.esc(CS.fmtDataHora(o.inicio)) + ". " +
                "Aceite em 1 toque na sua lista de espera abaixo (vale até " + CS.esc(CS.fmtHora(o.expira_em)) + ").</div>";
            }).join("");
          }).join("")
        : "";

      elReceita.innerHTML =
        (assinaturas.length || pacotes.length
          ? assinaturas.map(assinaturaHTML).join("") + pacotes.map(pacoteHTML).join("")
          : '<div class="vazio">Você ainda não tem plano nem pacote. Com o plano mensal, a manutenção vira crédito todo mês — sem sinal ao agendar.</div>') +
        '<p class="mt-2"><a class="btn" href="/planos">Ver planos e pacotes</a></p>' +
        (resp.atacado && resp.atacado.status === "solicitado"
          ? '<p class="texto-suave">Seu pedido de atacado para profissionais está aguardando a aprovação da Carol.</p>'
          : resp.atacado && resp.atacado.profissional
            ? '<p class="texto-suave">Atacado liberado: os preços de profissional aparecem na <a href="/loja">loja</a> para você.</p>'
            : "");

      elEspera.innerHTML = esperas.length
        ? esperas.map(esperaHTML).join("")
        : '<div class="vazio">Você não está em nenhuma lista de espera. Se o dia que você quer estiver cheio, entre na espera ao agendar e avisamos quando abrir vaga.</div>' +
          '<p class="mt-2"><a class="btn btn--contorno" href="/agendar">Agendar horário</a></p>';

      ligarBotoes();
    }).catch(function (e) {
      elReceita.innerHTML = CS.erroHTML(e.message, true);
      CS.ligarRetry(elReceita, carregarReceita);
    });
  }

  function ligarBotoes() {
    CS.$$("[data-pagar-fatura]").forEach(function (b) {
      b.addEventListener("click", function () {
        b.disabled = true;
        b.textContent = "Ativando…";
        CS.api("/api/receita/assinaturas/" + encodeURIComponent(b.getAttribute("data-pagar-fatura")) + "/confirmar-teste",
          { method: "POST", body: {} }).then(function () {
          CS.toast("Plano renovado! Créditos liberados.");
          carregarReceita();
        }).catch(function (e) { b.disabled = false; CS.toast(e.message, "erro"); });
      });
    });
    CS.$$("[data-pagar-pacote]").forEach(function (b) {
      b.addEventListener("click", function () {
        b.disabled = true;
        b.textContent = "Ativando…";
        CS.api("/api/receita/pacotes/compras/" + encodeURIComponent(b.getAttribute("data-pagar-pacote")) + "/confirmar-teste",
          { method: "POST", body: {} }).then(function () {
          CS.toast("Pacote ativado!");
          carregarReceita();
        }).catch(function (e) { b.disabled = false; CS.toast(e.message, "erro"); });
      });
    });
    CS.$$("[data-aceitar-oferta]").forEach(function (b) {
      b.addEventListener("click", function () {
        b.disabled = true;
        b.textContent = "Garantindo seu horário…";
        CS.api("/api/receita/espera/ofertas/" + encodeURIComponent(b.getAttribute("data-aceitar-oferta")) + "/aceitar",
          { method: "POST", body: {} }).then(function (resp) {
          var ag = resp.agendamento || {};
          CS.toast("Horário garantido: " + CS.fmtDataHora(ag.inicio) + " 💛");
          carregarReceita();
          if (window.CSRecarregarMinhaArea) window.CSRecarregarMinhaArea();
          else setTimeout(function () { window.location.reload(); }, 1200);
        }).catch(function (e) {
          b.disabled = false;
          b.textContent = "Aceitar horário";
          CS.toast(e.message, "erro");
          carregarReceita();
        });
      });
    });
    CS.$$("[data-recusar-oferta]").forEach(function (b) {
      b.addEventListener("click", function () {
        CS.api("/api/receita/espera/ofertas/" + encodeURIComponent(b.getAttribute("data-recusar-oferta")) + "/recusar",
          { method: "POST", body: {} }).then(function (resp) {
          CS.toast(resp.mensagem || "Você continua na lista de espera.");
          carregarReceita();
        }).catch(function (e) { CS.toast(e.message, "erro"); });
      });
    });
    CS.$$("[data-cancelar-espera]").forEach(function (b) {
      b.addEventListener("click", function () {
        CS.api("/api/receita/espera/" + encodeURIComponent(b.getAttribute("data-cancelar-espera")) + "/cancelar",
          { method: "POST", body: {} }).then(function () {
          CS.toast("Você saiu da lista de espera.");
          carregarReceita();
        }).catch(function (e) { CS.toast(e.message, "erro"); });
      });
    });
  }

  /* Só carrega com sessão: a Minha área principal controla login/área. */
  function tentarCarregar() {
    if (CS.$("#area-cliente") && !CS.$("#area-cliente").classList.contains("oculto")) {
      carregarReceita();
      return true;
    }
    return false;
  }
  if (!tentarCarregar()) {
    var tentativas = 0;
    var timer = setInterval(function () {
      tentativas += 1;
      if (tentarCarregar() || tentativas > 40) clearInterval(timer);
    }, 400);
  }
})();
