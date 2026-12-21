/* Projeto Elo — transparência, doação, solicitação e acompanhamento. */
(function () {
  "use strict";
  var CS = window.CS;
  document.getElementById("ano").textContent = new Date().getFullYear();
  CS.carregarConfigPublica().then(CS.atualizarLinksWhats);

  function fmtNumero(n) {
    return Number(n || 0).toLocaleString("pt-BR");
  }

  function renderNumeros(t) {
    var html = '<div class="elo-numeros">' +
      '<div class="elo-numero"><strong>' + fmtNumero(t.perucas_entregues) + '+</strong><span>perucas entregues</span></div>' +
      '<div class="elo-numero"><strong>' + fmtNumero(t.mulheres_atendidas) + '+</strong><span>mulheres atendidas</span></div>' +
      '<div class="elo-numero"><strong>' + fmtNumero(t.parceiros) + '</strong><span>parceiros na rede</span></div></div>';
    CS.$("#elo-numeros").innerHTML = html;
    CS.$("#elo-numeros-hero").innerHTML =
      '<p style="font-size:1.15rem;color:#ecd9cc"><strong style="color:#fff">' + fmtNumero(t.perucas_entregues) + "+ perucas entregues</strong> · " +
      fmtNumero(t.mulheres_atendidas) + "+ mulheres atendidas · " + fmtNumero(t.parceiros) + " parceiros</p>";
  }

  CS.api("/api/elo/transparencia").then(function (r) {
    renderNumeros(r.transparencia || {});
  }).catch(function () {
    CS.$("#elo-numeros").innerHTML = "";
    CS.$("#elo-numeros-hero").innerHTML = "<p>Transparência do projeto em atualização.</p>";
  });

  ["doa-whatsapp", "sol-whatsapp", "aco-whatsapp"].forEach(function (id) {
    var el = CS.$("#" + id);
    el.addEventListener("input", function () { el.value = CS.mascaraTelefone(el.value); });
  });

  function sucessoProtocolo(elId, registro, mensagem) {
    CS.$(elId).innerHTML =
      '<div class="protocolo-caixa"><p>Protocolo</p><strong>' + CS.esc(registro.protocolo) + "</strong>" +
      "<p>" + CS.esc(mensagem) + "</p>" +
      '<p><a class="btn" href="/minha-area">Acompanhar na Minha área</a></p></div>';
    CS.$(elId).scrollIntoView({ behavior: "smooth" });
  }

  CS.$("#form-doacao").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var btn = CS.$("#btn-doar");
    var corpo = {
      tipo: CS.$("#doa-tipo").value,
      nome: CS.$("#doa-nome").value.trim(),
      whatsapp: CS.telDigitos(CS.$("#doa-whatsapp").value),
      email: CS.$("#doa-email").value.trim() || null,
      descricao: CS.$("#doa-descricao").value.trim() || null
    };
    btn.disabled = true; btn.textContent = "Registrando…";
    CS.api("/api/elo/doacoes", { method: "POST", body: corpo }).then(function (r) {
      btn.disabled = false; btn.textContent = "Registrar doação";
      CS.$("#doacao-erro").innerHTML = "";
      sucessoProtocolo("#doacao-sucesso", r.doacao, r.mensagem);
      CS.$("#aco-protocolo").value = r.doacao.protocolo;
      CS.$("#aco-whatsapp").value = CS.$("#doa-whatsapp").value;
    }).catch(function (e) {
      btn.disabled = false; btn.textContent = "Registrar doação";
      CS.$("#doacao-erro").innerHTML = CS.erroHTML(e.message, false);
    });
  });

  CS.$("#form-solicitacao").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var btn = CS.$("#btn-solicitar");
    var corpo = {
      nome: CS.$("#sol-nome").value.trim(),
      whatsapp: CS.telDigitos(CS.$("#sol-whatsapp").value),
      email: CS.$("#sol-email").value.trim() || null,
      necessidade: CS.$("#sol-necessidade").value.trim()
    };
    btn.disabled = true; btn.textContent = "Enviando…";
    CS.api("/api/elo/solicitacoes", { method: "POST", body: corpo }).then(function (r) {
      btn.disabled = false; btn.textContent = "Enviar solicitação";
      CS.$("#solicitacao-erro").innerHTML = "";
      sucessoProtocolo("#solicitacao-sucesso", r.solicitacao, r.mensagem);
      CS.$("#aco-protocolo").value = r.solicitacao.protocolo;
      CS.$("#aco-whatsapp").value = CS.$("#sol-whatsapp").value;
    }).catch(function (e) {
      btn.disabled = false; btn.textContent = "Enviar solicitação";
      CS.$("#solicitacao-erro").innerHTML = CS.erroHTML(e.message, false);
    });
  });

  CS.$("#btn-acompanhar").addEventListener("click", function () {
    var btn = this;
    var el = CS.$("#acompanhar-resultado");
    btn.disabled = true;
    CS.api("/api/elo/acompanhar", {
      method: "POST",
      body: {
        protocolo: CS.$("#aco-protocolo").value.trim().toUpperCase(),
        whatsapp: CS.telDigitos(CS.$("#aco-whatsapp").value)
      }
    }).then(function (r) {
      btn.disabled = false;
      var reg = r.doacao || r.solicitacao;
      var tipo = r.tipo_registro === "doacao" ? "Doação · " + (reg.tipo_rotulo || "") : "Solicitação de peruca/cabelo";
      el.innerHTML = '<article class="pedido-card"><div class="agendamento-card__topo"><div>' +
        "<h3>" + CS.esc(reg.protocolo) + "</h3>" +
        '<p class="texto-suave">' + CS.esc(tipo) + " · registrado em " + CS.esc(CS.fmtDataHora(reg.criada_em)) + "</p></div>" +
        '<span class="etiqueta etiqueta--cobre">' + CS.esc(reg.status_rotulo) + "</span></div>" +
        "<p>Última atualização: " + CS.esc(CS.fmtDataHora(reg.atualizado_em)) + ". " +
        (reg.proximo_status ? "Próxima etapa: a Carol avança o registro e você vê aqui e na Minha área." : "Registro concluído. Obrigada por fazer parte do Elo!") +
        "</p></article>";
    }).catch(function (e) {
      btn.disabled = false;
      el.innerHTML = CS.erroHTML(e.message, false);
    });
  });
})();
