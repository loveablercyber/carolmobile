/* CarolSol Novo — Painel: Planos, pacotes, espera e atacado (Etapa 4) */
(function () {
  "use strict";
  var CS = window.CS;
  var estado = { servicos: [], planos: [], pacotes: [], editandoPlanoId: null, editandoPacoteId: null };

  function adminApi(caminho, opcoes) {
    return CS.api(caminho, opcoes).catch(function (e) {
      if (e && e.status === 401) { window.location.href = "/entrar"; return new Promise(function () {}); }
      throw e;
    });
  }

  function erro(msg) {
    CS.$("#receita-erro").innerHTML = msg ? CS.erroHTML(msg, false) : "";
    if (msg) window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function servicosCheckboxes(containerId, prefixo, selecionados) {
    var el = CS.$(containerId);
    if (!estado.servicos.length) {
      el.innerHTML = '<p class="texto-suave">Nenhum serviço cadastrado. Cadastre em Novo serviço.</p>';
      return;
    }
    el.innerHTML = estado.servicos.map(function (s) {
      var sel = (selecionados || []).filter(function (x) { return String(x.servico_id) === String(s.id); })[0];
      var qtd = sel ? (sel.quantidade_mes != null ? sel.quantidade_mes : sel.quantidade) : 1;
      return '<div class="linha-campos linha-campos--2" style="align-items:end">' +
        '<label class="check-grande' + (sel ? " selecionado" : "") + '">' +
        '<input type="checkbox" data-' + prefixo + '="' + CS.esc(s.id) + '"' + (sel ? " checked" : "") + ">" +
        '<span><span class="check-grande__titulo">' + CS.esc(s.nome) + "</span></span></label>" +
        '<div class="campo"><label>Quantidade</label>' +
        '<input type="number" min="1" max="50" step="1" inputmode="numeric" value="' + qtd + '" data-' + prefixo + '-qtd="' + CS.esc(s.id) + '"></div></div>';
    }).join("");
    CS.$$("[data-" + prefixo + "]", el).forEach(function (input) {
      input.addEventListener("change", function () {
        input.closest(".check-grande").classList.toggle("selecionado", input.checked);
      });
    });
  }

  function lerServicosMarcados(prefixo, campoQtd) {
    return CS.$$("[data-" + prefixo + "]:checked").map(function (input) {
      var id = input.getAttribute("data-" + prefixo);
      var qtdEl = CS.$("[data-" + prefixo + "-qtd=\"" + id + "\"]");
      var item = { servico_id: id };
      item[campoQtd] = Math.max(1, Number(qtdEl && qtdEl.value) || 1);
      return item;
    });
  }

  /* ---------- relatório ---------- */
  function carregarRelatorio() {
    adminApi("/api/admin/receita/relatorio").then(function (r) {
      CS.$("#receita-relatorio").innerHTML =
        '<div class="resumo"><dl>' +
        "<dt>Assinaturas ativas</dt><dd>" + r.assinaturas_ativas + "</dd>" +
        "<dt>Receita recorrente mensal (simulada)</dt><dd>" + CS.fmtBRL(r.receita_recorrente_mensal_simulada) + "</dd>" +
        "<dt>Mensalidades pagas no mês</dt><dd>" + CS.fmtBRL(r.faturas_pagas_no_mes.total) + " (" + r.faturas_pagas_no_mes.quantidade + ")</dd>" +
        "<dt>Pacotes vendidos no mês</dt><dd>" + CS.fmtBRL(r.pacotes_vendidos_no_mes.total) + " (" + r.pacotes_vendidos_no_mes.quantidade + ")</dd>" +
        "<dt>Créditos de plano usados no mês</dt><dd>" + r.creditos_usados_no_mes + "</dd>" +
        "<dt>Saldos de pacote usados no mês</dt><dd>" + r.saldos_pacote_usados_no_mes + "</dd>" +
        "<dt>Lista de espera ativa</dt><dd>" + r.lista_espera_ativa + "</dd>" +
        "<dt>Materiais baixados no mês</dt><dd>" + r.materiais_baixados_no_mes + "</dd>" +
        '</dl><p class="texto-suave">' + CS.esc(r.aviso) + "</p></div>";
    }).catch(function (e) {
      CS.$("#receita-relatorio").innerHTML = CS.erroHTML(e.message, true);
      CS.ligarRetry(CS.$("#receita-relatorio"), carregarRelatorio);
    });
  }

  /* ---------- planos ---------- */
  function carregarPlanos() {
    adminApi("/api/admin/receita/planos").then(function (resp) {
      estado.planos = resp.planos || [];
      var el = CS.$("#planos-admin-lista");
      el.innerHTML = estado.planos.length ? estado.planos.map(function (p) {
        var assinantes = (p.assinantes || []).map(function (a) { return a.status + ": " + a.total; }).join(" · ");
        return '<article class="card" style="margin-bottom:12px"><h3>' + CS.esc(p.nome) + "</h3>" +
          '<p class="card__preco">' + CS.fmtBRL(p.mensalidade) + " <small>/mês · " + (p.ativo ? "ativo" : "inativo") + "</small></p>" +
          '<p class="texto-suave">' + p.inclusos.map(function (i) { return i.quantidade_mes + "× " + CS.esc(i.servico_nome); }).join(" + ") +
          (p.desconto_extras_pct > 0 ? " · " + p.desconto_extras_pct + "% nos extras" : "") + "</p>" +
          (assinantes ? '<p class="texto-suave">Assinantes — ' + CS.esc(assinantes) + "</p>" : "") +
          '<p><button type="button" class="btn btn--contorno btn--pequeno" data-editar-plano="' + CS.esc(p.id) + '">Editar</button> ' +
          '<button type="button" class="btn btn--contorno btn--pequeno" data-excluir-plano="' + CS.esc(p.id) + '">Excluir/desativar</button></p></article>';
      }).join("") : '<div class="vazio">Nenhum plano cadastrado. Crie o primeiro abaixo.</div>';
      CS.$$("[data-editar-plano]", el).forEach(function (b) {
        b.addEventListener("click", function () {
          var p = estado.planos.filter(function (x) { return String(x.id) === b.getAttribute("data-editar-plano"); })[0];
          if (!p) return;
          estado.editandoPlanoId = p.id;
          CS.$("#plano-form-titulo").textContent = "Editar plano";
          CS.$("#pl-nome").value = p.nome;
          CS.$("#pl-descricao").value = p.descricao || "";
          CS.$("#pl-mensalidade").value = p.mensalidade;
          CS.$("#pl-desconto").value = p.desconto_extras_pct;
          CS.$("#pl-ativo").checked = p.ativo !== false;
          servicosCheckboxes("#pl-inclusos-lista", "pl-incluso", p.inclusos);
          CS.$("#pl-nome").scrollIntoView({ behavior: "smooth" });
        });
      });
      CS.$$("[data-excluir-plano]", el).forEach(function (b) {
        b.addEventListener("click", function () {
          if (!window.confirm("Excluir ou desativar este plano?")) return;
          adminApi("/api/admin/receita/planos/" + encodeURIComponent(b.getAttribute("data-excluir-plano")), { method: "DELETE" })
            .then(function (r) { CS.toast(r.aviso || "Plano excluído."); carregarTudo(); })
            .catch(function (e) { erro(e.message); });
        });
      });
    }).catch(function (e) {
      CS.$("#planos-admin-lista").innerHTML = CS.erroHTML(e.message, true);
      CS.ligarRetry(CS.$("#planos-admin-lista"), carregarPlanos);
    });
  }

  function limparPlano() {
    estado.editandoPlanoId = null;
    CS.$("#plano-form-titulo").textContent = "Novo plano";
    CS.$("#pl-nome").value = "";
    CS.$("#pl-descricao").value = "";
    CS.$("#pl-mensalidade").value = "";
    CS.$("#pl-desconto").value = 10;
    CS.$("#pl-ativo").checked = true;
    servicosCheckboxes("#pl-inclusos-lista", "pl-incluso", []);
  }

  /* ---------- assinaturas ---------- */
  function carregarAssinaturas() {
    adminApi("/api/admin/receita/assinaturas").then(function (resp) {
      var lista = resp.assinaturas || [];
      var el = CS.$("#assinaturas-lista");
      el.innerHTML = lista.length ? lista.map(function (a) {
        var creditos = (a.creditos || []).map(function (c) {
          return CS.esc(c.servico_nome) + ": " + c.restantes + "/" + c.total;
        }).join(" · ");
        var faturaPendente = (a.faturas || []).some(function (f) { return f.status === "pendente"; });
        var acoes = "";
        if (a.status === "ativa") acoes += '<button type="button" class="btn btn--contorno btn--pequeno" data-assinatura-acao="pausar" data-id="' + CS.esc(a.id) + '">Pausar</button> ';
        if (a.status === "pausada") acoes += '<button type="button" class="btn btn--contorno btn--pequeno" data-assinatura-acao="reativar" data-id="' + CS.esc(a.id) + '">Reativar</button> ';
        if (a.status === "ativa") acoes += '<button type="button" class="btn btn--contorno btn--pequeno" data-assinatura-acao="inadimplente" data-id="' + CS.esc(a.id) + '">Simular inadimplência</button> ';
        if (faturaPendente) acoes += '<button type="button" class="btn btn--pequeno" data-assinatura-acao="registrar-pagamento" data-id="' + CS.esc(a.id) + '">Registrar pagamento (teste)</button> ';
        if (a.status !== "cancelada") acoes += '<button type="button" class="btn btn--contorno btn--pequeno" data-assinatura-acao="cancelar" data-id="' + CS.esc(a.id) + '">Cancelar</button>';
        return '<article class="card" style="margin-bottom:12px"><h3>' + CS.esc(a.cliente.nome) + " — " + CS.esc(a.plano_nome) + "</h3>" +
          '<p class="texto-suave">' + CS.esc(CS.fmtTelefone(a.cliente.telefone)) + " · " + CS.esc(a.status_rotulo) +
          (a.proximo_vencimento ? " · vence " + CS.esc(CS.fmtDataHora(a.proximo_vencimento)) : "") + "</p>" +
          (creditos ? '<p class="texto-suave">Créditos do ciclo: ' + creditos + "</p>" : "") +
          "<p>" + acoes + "</p></article>";
      }).join("") : '<div class="vazio">Nenhuma assinatura ainda. As clientes assinam em /planos.</div>';
      CS.$$("[data-assinatura-acao]", el).forEach(function (b) {
        b.addEventListener("click", function () {
          var acao = b.getAttribute("data-assinatura-acao");
          if (acao === "cancelar" && !window.confirm("Cancelar esta assinatura? Os benefícios param na hora.")) return;
          b.disabled = true;
          adminApi("/api/admin/receita/assinaturas/" + encodeURIComponent(b.getAttribute("data-id")) + "/" + acao, { method: "POST", body: {} })
            .then(function () { CS.toast("Assinatura atualizada."); carregarTudo(); })
            .catch(function (e) { b.disabled = false; erro(e.message); });
        });
      });
    }).catch(function (e) {
      CS.$("#assinaturas-lista").innerHTML = CS.erroHTML(e.message, true);
      CS.ligarRetry(CS.$("#assinaturas-lista"), carregarAssinaturas);
    });
  }

  /* ---------- pacotes ---------- */
  function carregarPacotes() {
    adminApi("/api/admin/receita/pacotes").then(function (resp) {
      estado.pacotes = resp.pacotes || [];
      var el = CS.$("#pacotes-admin-lista");
      el.innerHTML = estado.pacotes.length ? estado.pacotes.map(function (p) {
        return '<article class="card" style="margin-bottom:12px"><h3>' + CS.esc(p.nome) + "</h3>" +
          '<p class="card__preco">' + CS.fmtBRL(p.preco_fechado) + " <small>· " + (p.ativo ? "ativo" : "inativo") + " · válido por " + p.validade_dias + " dias</small></p>" +
          '<p class="texto-suave">' + p.itens.map(function (i) { return i.quantidade + "× " + CS.esc(i.servico_nome); }).join(" + ") + "</p>" +
          '<p><button type="button" class="btn btn--contorno btn--pequeno" data-editar-pacote="' + CS.esc(p.id) + '">Editar</button> ' +
          '<button type="button" class="btn btn--contorno btn--pequeno" data-excluir-pacote="' + CS.esc(p.id) + '">Excluir/desativar</button></p></article>';
      }).join("") : '<div class="vazio">Nenhum pacote cadastrado. Crie o primeiro abaixo.</div>';
      CS.$$("[data-editar-pacote]", el).forEach(function (b) {
        b.addEventListener("click", function () {
          var p = estado.pacotes.filter(function (x) { return String(x.id) === b.getAttribute("data-editar-pacote"); })[0];
          if (!p) return;
          estado.editandoPacoteId = p.id;
          CS.$("#pacote-form-titulo").textContent = "Editar pacote";
          CS.$("#pc-nome").value = p.nome;
          CS.$("#pc-descricao").value = p.descricao || "";
          CS.$("#pc-preco").value = p.preco_fechado;
          CS.$("#pc-validade").value = p.validade_dias;
          CS.$("#pc-ativo").checked = p.ativo !== false;
          servicosCheckboxes("#pc-itens-lista", "pc-item", p.itens);
          CS.$("#pc-nome").scrollIntoView({ behavior: "smooth" });
        });
      });
      CS.$$("[data-excluir-pacote]", el).forEach(function (b) {
        b.addEventListener("click", function () {
          if (!window.confirm("Excluir ou desativar este pacote?")) return;
          adminApi("/api/admin/receita/pacotes/" + encodeURIComponent(b.getAttribute("data-excluir-pacote")), { method: "DELETE" })
            .then(function (r) { CS.toast(r.aviso || "Pacote excluído."); carregarTudo(); })
            .catch(function (e) { erro(e.message); });
        });
      });
    }).catch(function (e) {
      CS.$("#pacotes-admin-lista").innerHTML = CS.erroHTML(e.message, true);
      CS.ligarRetry(CS.$("#pacotes-admin-lista"), carregarPacotes);
    });
  }

  function limparPacote() {
    estado.editandoPacoteId = null;
    CS.$("#pacote-form-titulo").textContent = "Novo pacote";
    CS.$("#pc-nome").value = "";
    CS.$("#pc-descricao").value = "";
    CS.$("#pc-preco").value = "";
    CS.$("#pc-validade").value = 180;
    CS.$("#pc-ativo").checked = true;
    servicosCheckboxes("#pc-itens-lista", "pc-item", []);
  }

  function carregarCompras() {
    adminApi("/api/admin/receita/pacotes/compras").then(function (resp) {
      var lista = resp.compras || [];
      var el = CS.$("#compras-pacotes-lista");
      el.innerHTML = lista.length ? lista.map(function (c) {
        var saldos = (c.saldos || []).map(function (s) {
          return CS.esc(s.servico_nome) + ": " + s.restantes + "/" + s.total;
        }).join(" · ");
        return '<article class="card" style="margin-bottom:12px"><h3>' + CS.esc(c.cliente.nome) + " — " + CS.esc(c.pacote_nome) + "</h3>" +
          '<p class="texto-suave">' + CS.esc(CS.fmtTelefone(c.cliente.telefone)) + " · " + CS.esc(c.status_rotulo) +
          (c.validade_ate ? " · válido até " + CS.esc(CS.fmtDataHora(c.validade_ate)) : "") + "</p>" +
          (saldos ? '<p class="texto-suave">Saldos: ' + saldos + "</p>" : "") +
          (["aguardando_pagamento", "ativa"].indexOf(c.status) >= 0
            ? '<p><button type="button" class="btn btn--contorno btn--pequeno" data-cancelar-compra="' + CS.esc(c.id) + '">Cancelar compra</button></p>' : "") +
          "</article>";
      }).join("") : '<div class="vazio">Nenhuma venda de pacote ainda.</div>';
      CS.$$("[data-cancelar-compra]", el).forEach(function (b) {
        b.addEventListener("click", function () {
          if (!window.confirm("Cancelar esta compra de pacote? O saldo para de valer.")) return;
          adminApi("/api/admin/receita/pacotes/compras/" + encodeURIComponent(b.getAttribute("data-cancelar-compra")) + "/cancelar", { method: "POST", body: {} })
            .then(function () { CS.toast("Compra cancelada."); carregarTudo(); })
            .catch(function (e) { erro(e.message); });
        });
      });
    }).catch(function (e) {
      CS.$("#compras-pacotes-lista").innerHTML = CS.erroHTML(e.message, true);
      CS.ligarRetry(CS.$("#compras-pacotes-lista"), carregarCompras);
    });
  }

  /* ---------- espera ---------- */
  function carregarEspera() {
    adminApi("/api/admin/receita/espera").then(function (resp) {
      var esperas = resp.esperas || [];
      var ofertas = resp.ofertas || [];
      var el = CS.$("#espera-admin-lista");
      el.innerHTML = esperas.length ? esperas.map(function (e) {
        return '<article class="card" style="margin-bottom:12px"><h3>' + CS.esc(e.cliente_nome) + " — " + CS.esc(e.servico_nome) + "</h3>" +
          '<p class="texto-suave">' + CS.esc(CS.fmtTelefone(e.cliente_telefone)) + " · prefere " +
          CS.esc({ manha: "manhã", tarde: "tarde", noite: "noite", qualquer: "qualquer horário" }[e.periodo_preferencia] || e.periodo_preferencia) +
          (e.data_preferencia ? " · dia " + CS.esc(CS.fmtData(e.data_preferencia + "T12:00:00-03:00")) : "") +
          " · " + CS.esc(e.status) + " · entrou em " + CS.esc(CS.fmtDataHora(e.criada_em)) + "</p>" +
          (["aguardando", "ofertada"].indexOf(e.status) >= 0
            ? '<p><button type="button" class="btn btn--contorno btn--pequeno" data-cancelar-espera-admin="' + CS.esc(e.id) + '">Remover da espera</button></p>' : "") +
          "</article>";
      }).join("") : '<div class="vazio">Ninguém na lista de espera agora. Quando um horário for cancelado, a vaga é oferecida automaticamente.</div>';
      CS.$$("[data-cancelar-espera-admin]", el).forEach(function (b) {
        b.addEventListener("click", function () {
          adminApi("/api/admin/receita/espera/" + encodeURIComponent(b.getAttribute("data-cancelar-espera-admin")) + "/cancelar", { method: "POST", body: {} })
            .then(function () { CS.toast("Removida da lista de espera."); carregarTudo(); })
            .catch(function (e) { erro(e.message); });
        });
      });
      CS.$("#ofertas-admin-lista").innerHTML = ofertas.length ? ofertas.map(function (o) {
        return '<p class="texto-suave">' + CS.esc(o.cliente_nome) + " · " + CS.esc(o.servico_nome) + " · " +
          CS.esc(CS.fmtDataHora(o.inicio)) + " · oferta " + CS.esc(o.status) +
          (o.status === "pendente" ? " (expira " + CS.esc(CS.fmtDataHora(o.expira_em)) + ")" : "") + "</p>";
      }).join("") : '<p class="texto-suave">Nenhuma oferta gerada ainda.</p>';
    }).catch(function (e) {
      CS.$("#espera-admin-lista").innerHTML = CS.erroHTML(e.message, true);
      CS.ligarRetry(CS.$("#espera-admin-lista"), carregarEspera);
    });
  }

  /* ---------- atacado ---------- */
  function carregarAtacado() {
    adminApi("/api/admin/loja/atacado").then(function (resp) {
      var lista = resp.solicitacoes || [];
      var el = CS.$("#atacado-admin-lista");
      el.innerHTML = lista.length ? lista.map(function (c) {
        var statusTxt = c.profissional ? "atacado liberado" : (c.atacado_status === "solicitado" ? "aguardando sua aprovação" : c.atacado_status);
        return '<article class="card" style="margin-bottom:12px"><h3>' + CS.esc(c.nome) + "</h3>" +
          '<p class="texto-suave">' + CS.esc(CS.fmtTelefone(c.telefone)) + " · " + CS.esc(statusTxt) +
          (c.atacado_mensagem ? '<br>“' + CS.esc(c.atacado_mensagem) + "”" : "") + "</p>" +
          (c.atacado_status === "solicitado"
            ? '<p><button type="button" class="btn btn--pequeno" data-atacado-aprovar="' + CS.esc(c.id) + '">Aprovar atacado</button> ' +
              '<button type="button" class="btn btn--contorno btn--pequeno" data-atacado-recusar="' + CS.esc(c.id) + '">Recusar</button></p>'
            : c.profissional
              ? '<p><button type="button" class="btn btn--contorno btn--pequeno" data-atacado-recusar="' + CS.esc(c.id) + '">Revogar atacado</button></p>'
              : '<p><button type="button" class="btn btn--contorno btn--pequeno" data-atacado-aprovar="' + CS.esc(c.id) + '">Liberar atacado</button></p>') +
          "</article>";
      }).join("") : '<div class="vazio">Nenhuma solicitação de atacado ainda. As profissionais pedem na loja, em “Para profissionais”.</div>';
      CS.$$("[data-atacado-aprovar]", el).forEach(function (b) {
        b.addEventListener("click", function () {
          adminApi("/api/admin/loja/atacado/" + encodeURIComponent(b.getAttribute("data-atacado-aprovar")) + "/aprovar", { method: "POST", body: {} })
            .then(function () { CS.toast("Atacado liberado para esta cliente."); carregarTudo(); })
            .catch(function (e) { erro(e.message); });
        });
      });
      CS.$$("[data-atacado-recusar]", el).forEach(function (b) {
        b.addEventListener("click", function () {
          adminApi("/api/admin/loja/atacado/" + encodeURIComponent(b.getAttribute("data-atacado-recusar")) + "/recusar", { method: "POST", body: {} })
            .then(function () { CS.toast("Atacado recusado/revogado."); carregarTudo(); })
            .catch(function (e) { erro(e.message); });
        });
      });
    }).catch(function (e) {
      CS.$("#atacado-admin-lista").innerHTML = CS.erroHTML(e.message, true);
      CS.ligarRetry(CS.$("#atacado-admin-lista"), carregarAtacado);
    });
  }

  /* ---------- ações dos formulários ---------- */
  function ligarFormularios() {
    CS.$("#btn-salvar-plano").addEventListener("click", function () {
      var payload = {
        nome: CS.$("#pl-nome").value.trim(),
        descricao: CS.$("#pl-descricao").value.trim(),
        mensalidade: Number(CS.$("#pl-mensalidade").value),
        desconto_extras_pct: Number(CS.$("#pl-desconto").value) || 0,
        ativo: CS.$("#pl-ativo").checked,
        inclusos: lerServicosMarcados("pl-incluso", "quantidade_mes")
      };
      if (!payload.nome || !(payload.mensalidade >= 0) || !payload.inclusos.length) {
        erro("Preencha nome, mensalidade e marque ao menos um serviço incluso.");
        return;
      }
      var btn = this;
      btn.disabled = true;
      var req = estado.editandoPlanoId
        ? adminApi("/api/admin/receita/planos/" + encodeURIComponent(estado.editandoPlanoId), { method: "PUT", body: payload })
        : adminApi("/api/admin/receita/planos", { method: "POST", body: payload });
      req.then(function () {
        btn.disabled = false;
        erro("");
        CS.toast("Plano salvo!");
        limparPlano();
        carregarTudo();
      }).catch(function (e) { btn.disabled = false; erro(e.message); });
    });
    CS.$("#btn-limpar-plano").addEventListener("click", limparPlano);

    CS.$("#btn-salvar-pacote").addEventListener("click", function () {
      var payload = {
        nome: CS.$("#pc-nome").value.trim(),
        descricao: CS.$("#pc-descricao").value.trim(),
        preco_fechado: Number(CS.$("#pc-preco").value),
        validade_dias: Number(CS.$("#pc-validade").value) || 180,
        ativo: CS.$("#pc-ativo").checked,
        itens: lerServicosMarcados("pc-item", "quantidade")
      };
      if (!payload.nome || !(payload.preco_fechado >= 0) || !payload.itens.length) {
        erro("Preencha nome, preço fechado e marque ao menos um serviço do pacote.");
        return;
      }
      var btn = this;
      btn.disabled = true;
      var req = estado.editandoPacoteId
        ? adminApi("/api/admin/receita/pacotes/" + encodeURIComponent(estado.editandoPacoteId), { method: "PUT", body: payload })
        : adminApi("/api/admin/receita/pacotes", { method: "POST", body: payload });
      req.then(function () {
        btn.disabled = false;
        erro("");
        CS.toast("Pacote salvo!");
        limparPacote();
        carregarTudo();
      }).catch(function (e) { btn.disabled = false; erro(e.message); });
    });
    CS.$("#btn-limpar-pacote").addEventListener("click", limparPacote);

    CS.$("#btn-processar-renovacoes").addEventListener("click", function () {
      adminApi("/api/admin/receita/assinaturas/processar-renovacoes", { method: "POST", body: {} })
        .then(function (r) { CS.toast(r.mensagem || "Renovações processadas."); carregarTudo(); })
        .catch(function (e) { erro(e.message); });
    });
    CS.$("#btn-processar-espera").addEventListener("click", function () {
      adminApi("/api/admin/receita/espera/processar", { method: "POST", body: {} })
        .then(function (r) { CS.toast(r.ofertas_expiradas + " oferta(s) expirada(s)."); carregarTudo(); })
        .catch(function (e) { erro(e.message); });
    });
  }

  function carregarTudo() {
    carregarRelatorio();
    carregarPlanos();
    carregarAssinaturas();
    carregarPacotes();
    carregarCompras();
    carregarEspera();
    carregarAtacado();
  }

  var formulariosLigados = false;
  window.PainelReceita = {
    carregar: function () {
      if (!formulariosLigados) { ligarFormularios(); formulariosLigados = true; }
      adminApi("/api/admin/servicos").then(function (raw) {
        estado.servicos = CS.asArray(raw && (raw.servicos || raw));
        if (!estado.editandoPlanoId) servicosCheckboxes("#pl-inclusos-lista", "pl-incluso", []);
        if (!estado.editandoPacoteId) servicosCheckboxes("#pc-itens-lista", "pc-item", []);
      }).catch(function () {});
      carregarTudo();
    }
  };
})();
