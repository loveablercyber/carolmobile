/* Sol Hair Closet — Minha área: pedidos, favoritos, endereços e recompra.
   Roda junto de minha-area.js: quando a área da cliente fica visível
   (login concluído), carrega as seções da loja. */
(function () {
  "use strict";
  var CS = window.CS;
  var carregado = false;
  var estado = { pedidos: [], favoritos: [], enderecos: [], editandoEndereco: null };

  var ROTULOS = {
    novo: ["Novo", "etiqueta--aviso"],
    aguardando_pagamento: ["Aguardando pagamento", "etiqueta--aviso"],
    pago: ["Pago", "etiqueta--ok"],
    preparando: ["Preparando", "etiqueta--cobre"],
    enviado: ["Enviado", "etiqueta--cobre"],
    entregue: ["Entregue", "etiqueta--ok"],
    cancelado: ["Cancelado", "etiqueta--erro"]
  };

  function etiquetaStatus(status) {
    var m = ROTULOS[status] || [status || "—", ""];
    return '<span class="etiqueta ' + m[1] + '">' + CS.esc(m[0]) + "</span>";
  }

  function enderecoTexto(e) {
    if (!e || e.retirada_salao || !e.rua) return "Retirada no salão";
    return e.rua + ", " + e.numero + (e.complemento ? " — " + e.complemento : "") +
      " · " + e.bairro + " · " + e.cidade + "/" + e.estado + " · CEP " + (e.cep_formatado || e.cep);
  }

  /* ---------------- Pedidos ---------------- */
  function cardPedido(p) {
    var itens = (p.itens || []).map(function (i) {
      return "<li>" + CS.esc(i.nome) + (i.variante ? " · " + CS.esc(i.variante) : "") +
        " × " + i.quantidade + " — " + CS.fmtBRL(i.subtotal) +
        (i.origem === "aliexpress" ? ' <span class="etiqueta etiqueta--aviso">Importado</span>' : "") + "</li>";
    }).join("");
    var rastreio = p.rastreio
      ? '<p><strong>Rastreio:</strong> ' + CS.esc(p.rastreio) + "</p>"
      : (p.status === "enviado" ? "<p class='texto-suave'>Rastreio em breve — a Carol registra aqui ao despachar.</p>" : "");
    var pagar = p.status === "aguardando_pagamento"
      ? '<p class="alerta alerta--aviso">Pagamento pendente (teste). <button type="button" class="btn btn--pequeno" data-pagar-pedido="' + CS.esc(p.id) + '">Simular pagamento</button></p>'
      : "";
    return '<article class="pedido-card"><div class="agendamento-card__topo"><div>' +
      "<h3>Pedido " + CS.esc(p.numero) + "</h3>" +
      '<p class="texto-suave">' + CS.esc(CS.fmtDataHora(p.criado_em)) + " · Total " + CS.fmtBRL(p.total) + "</p></div>" +
      etiquetaStatus(p.status) + "</div>" +
      '<ul class="pedido-itens">' + itens + "</ul>" +
      '<div class="totais__linha"><span>Produtos</span><span>' + CS.fmtBRL(p.subtotal) + "</span></div>" +
      (p.desconto_cupom > 0 ? '<div class="totais__linha"><span>Cupom</span><span>−' + CS.fmtBRL(p.desconto_cupom) + "</span></div>" : "") +
      (p.desconto_pix > 0 ? '<div class="totais__linha"><span>Pix −5%</span><span>−' + CS.fmtBRL(p.desconto_pix) + "</span></div>" : "") +
      '<div class="totais__linha"><span>Frete</span><span>' + (p.frete > 0 ? CS.fmtBRL(p.frete) : "Grátis") + "</span></div>" +
      '<div class="totais__linha totais__total"><span>Total</span><span>' + CS.fmtBRL(p.total) + "</span></div>" +
      "<p class='mt-1'><strong>Entrega:</strong> " + CS.esc(enderecoTexto(p.endereco)) + "</p>" + rastreio + pagar +
      '<div class="agendamento-card__acoes">' +
      '<button type="button" class="btn btn--contorno" data-recompra="' + CS.esc(p.id) + '">Comprar de novo</button>' +
      '<a class="btn btn--contorno" href="/loja">Ver a loja</a></div></article>';
  }

  function renderPedidos() {
    var el = CS.$("#meus-pedidos");
    if (!el) return;
    if (!estado.pedidos.length) {
      el.innerHTML = '<div class="vazio">Você ainda não fez pedidos na loja. <a href="/loja">Conheça a Sol Hair Closet</a> — Pix com 5% de desconto!</div>';
      return;
    }
    el.innerHTML = estado.pedidos.map(cardPedido).join("");
    CS.$$("[data-recompra]", el).forEach(function (b) {
      b.addEventListener("click", function () {
        b.disabled = true;
        b.textContent = "Montando sua sacola…";
        CS.api("/api/loja/meus-pedidos/" + encodeURIComponent(b.getAttribute("data-recompra")) + "/recompra", { method: "POST", body: {} })
          .then(function (r) {
            window.Sacola.substituir(r.sacola);
            CS.toast("Sacola remontada com os itens do pedido!");
            (r.avisos || []).forEach(function (a) { CS.toast(a, "erro"); });
            window.Sacola.abrir();
            b.disabled = false;
            b.textContent = "Comprar de novo";
          })
          .catch(function (e) {
            b.disabled = false;
            b.textContent = "Comprar de novo";
            CS.toast(e.message, "erro");
          });
      });
    });
    CS.$$("[data-pagar-pedido]", el).forEach(function (b) {
      b.addEventListener("click", function () {
        b.disabled = true;
        CS.api("/api/loja/pedidos/" + encodeURIComponent(b.getAttribute("data-pagar-pedido")) + "/confirmar-teste", { method: "POST", body: {} })
          .then(function () { CS.toast("Pagamento confirmado!"); carregarPedidos(); })
          .catch(function (e) { b.disabled = false; CS.toast(e.message, "erro"); });
      });
    });
  }

  function carregarPedidos() {
    return CS.api("/api/loja/meus-pedidos").then(function (raw) {
      estado.pedidos = CS.asArray(raw && (raw.pedidos || raw));
      renderPedidos();
    }).catch(function (e) {
      var el = CS.$("#meus-pedidos");
      if (el && e.status !== 401) el.innerHTML = CS.erroHTML(e.message, true);
      if (el) CS.ligarRetry(el, carregarPedidos);
    });
  }

  /* ---------------- Favoritos ---------------- */
  function renderFavoritos() {
    var el = CS.$("#meus-favoritos");
    if (!el) return;
    if (!estado.favoritos.length) {
      el.innerHTML = '<div class="vazio">Nenhum favorito ainda. Toque no coração de um produto na <a href="/loja">loja</a> para guardar aqui.</div>';
      return;
    }
    el.innerHTML = '<div class="grade-produtos">' + estado.favoritos.map(function (p) {
      return '<article class="produto-card">' +
        '<a class="produto-card__foto" href="/loja/produto/' + CS.esc(p.slug) + '">' +
        (p.foto ? '<img src="' + CS.esc(p.foto) + '" alt="' + CS.esc(p.nome) + '" loading="lazy">' : "") + "</a>" +
        '<div class="produto-card__corpo"><h3 class="produto-card__nome">' + CS.esc(p.nome) + "</h3>" +
        '<p class="produto-card__preco">' + CS.fmtBRL(p.preco_a_partir_de) + "</p>" +
        '<p class="produto-card__pix">' + CS.fmtBRL(p.preco_pix) + " no Pix</p>" +
        '<div class="produto-card__acoes"><a class="btn" href="/loja/produto/' + CS.esc(p.slug) + '">Ver produto</a>' +
        '<button type="button" class="btn-favorito ativo" data-desfavoritar="' + CS.esc(p.id) + '" aria-label="Remover dos favoritos">♥</button></div>' +
        "</div></article>";
    }).join("") + "</div>";
    CS.$$("[data-desfavoritar]", el).forEach(function (b) {
      b.addEventListener("click", function () {
        b.disabled = true;
        CS.api("/api/loja/favoritos/" + encodeURIComponent(b.getAttribute("data-desfavoritar")), { method: "DELETE" })
          .then(function () { CS.toast("Removido dos favoritos."); carregarFavoritos(); })
          .catch(function (e) { b.disabled = false; CS.toast(e.message, "erro"); });
      });
    });
  }

  function carregarFavoritos() {
    return CS.api("/api/loja/favoritos").then(function (raw) {
      estado.favoritos = CS.asArray(raw && (raw.favoritos || raw));
      renderFavoritos();
    }).catch(function (e) {
      var el = CS.$("#meus-favoritos");
      if (el && e.status !== 401) el.innerHTML = CS.erroHTML(e.message, true);
    });
  }

  /* ---------------- Endereços ---------------- */
  function formEndereco(e) {
    e = e || {};
    return '<div class="painel-passo"><h3>' + (estado.editandoEndereco ? "Editar endereço" : "Novo endereço") + "</h3>" +
      '<div id="endereco-erro"></div>' +
      '<div class="linha-campos linha-campos--2">' +
      '<div class="campo"><label for="end-rotulo">Apelido (ex.: Casa)</label><input type="text" id="end-rotulo" value="' + CS.esc(e.rotulo || "") + '"></div>' +
      '<div class="campo"><label for="end-destinatario">Quem recebe</label><input type="text" id="end-destinatario" value="' + CS.esc(e.destinatario || "") + '"></div></div>' +
      '<div class="linha-campos linha-campos--2">' +
      '<div class="campo"><label for="end-cep">CEP</label><input type="text" id="end-cep" inputmode="numeric" value="' + CS.esc(e.cep_formatado || e.cep || "") + '"></div>' +
      '<div class="campo"><label for="end-rua">Rua / avenida</label><input type="text" id="end-rua" value="' + CS.esc(e.rua || "") + '"></div></div>' +
      '<div class="linha-campos linha-campos--3">' +
      '<div class="campo"><label for="end-numero">Número</label><input type="text" id="end-numero" value="' + CS.esc(e.numero || "") + '"></div>' +
      '<div class="campo"><label for="end-complemento">Complemento</label><input type="text" id="end-complemento" value="' + CS.esc(e.complemento || "") + '"></div>' +
      '<div class="campo"><label for="end-bairro">Bairro</label><input type="text" id="end-bairro" value="' + CS.esc(e.bairro || "") + '"></div></div>' +
      '<div class="linha-campos linha-campos--2">' +
      '<div class="campo"><label for="end-cidade">Cidade</label><input type="text" id="end-cidade" value="' + CS.esc(e.cidade || "") + '"></div>' +
      '<div class="campo"><label for="end-estado">UF</label><input type="text" id="end-estado" maxlength="2" value="' + CS.esc(e.estado || "") + '"></div></div>' +
      '<label class="interruptor"><input type="checkbox" id="end-padrao"' + (e.padrao ? " checked" : "") + "> Endereço padrão</label>" +
      '<div class="modal__acoes"><button type="button" class="btn" id="btn-salvar-endereco">Salvar endereço</button>' +
      '<button type="button" class="btn btn--contorno" id="btn-cancelar-endereco">Cancelar</button></div></div>';
  }

  function abrirFormEndereco(e) {
    estado.editandoEndereco = e ? e.id : null;
    CS.$("#endereco-form").innerHTML = formEndereco(e);
    CS.$("#endereco-form").scrollIntoView({ behavior: "smooth" });
    CS.$("#btn-cancelar-endereco").addEventListener("click", function () {
      estado.editandoEndereco = null;
      CS.$("#endereco-form").innerHTML = "";
    });
    CS.$("#btn-salvar-endereco").addEventListener("click", function () {
      var btn = this;
      var corpo = {
        rotulo: CS.$("#end-rotulo").value.trim(),
        destinatario: CS.$("#end-destinatario").value.trim(),
        cep: CS.$("#end-cep").value,
        rua: CS.$("#end-rua").value.trim(),
        numero: CS.$("#end-numero").value.trim(),
        complemento: CS.$("#end-complemento").value.trim(),
        bairro: CS.$("#end-bairro").value.trim(),
        cidade: CS.$("#end-cidade").value.trim(),
        estado: CS.$("#end-estado").value.trim(),
        padrao: CS.$("#end-padrao").checked
      };
      btn.disabled = true;
      var req = estado.editandoEndereco
        ? CS.api("/api/loja/enderecos/" + encodeURIComponent(estado.editandoEndereco), { method: "PUT", body: corpo })
        : CS.api("/api/loja/enderecos", { method: "POST", body: corpo });
      req.then(function () {
        CS.toast("Endereço salvo!");
        estado.editandoEndereco = null;
        CS.$("#endereco-form").innerHTML = "";
        carregarEnderecos();
      }).catch(function (e2) {
        btn.disabled = false;
        CS.$("#endereco-erro").innerHTML = CS.erroHTML(e2.message, false);
      });
    });
  }

  function renderEnderecos() {
    var el = CS.$("#meus-enderecos");
    if (!el) return;
    var lista = estado.enderecos.length
      ? estado.enderecos.map(function (e) {
          return '<article class="pedido-card"><div class="agendamento-card__topo"><div>' +
            "<h3>" + CS.esc(e.rotulo || e.destinatario) + "</h3>" +
            '<p class="texto-suave">' + CS.esc(e.destinatario) + "<br>" + CS.esc(enderecoTexto(e)) + "</p></div>" +
            (e.padrao ? '<span class="etiqueta etiqueta--ok">Padrão</span>' : "") + "</div>" +
            '<div class="agendamento-card__acoes">' +
            '<button type="button" class="btn btn--contorno" data-editar-endereco="' + CS.esc(e.id) + '">Editar</button>' +
            '<button type="button" class="btn btn--perigo" data-excluir-endereco="' + CS.esc(e.id) + '">Excluir</button>' +
            "</div></article>";
        }).join("")
      : '<div class="vazio">Nenhum endereço salvo. Adicione um para comprar mais rápido.</div>';
    el.innerHTML = lista + '<p class="mt-2"><button type="button" class="btn" id="btn-novo-endereco">Adicionar endereço</button></p>';
    CS.$("#btn-novo-endereco").addEventListener("click", function () { abrirFormEndereco(null); });
    CS.$$("[data-editar-endereco]", el).forEach(function (b) {
      b.addEventListener("click", function () {
        var e = estado.enderecos.filter(function (x) { return String(x.id) === b.getAttribute("data-editar-endereco"); })[0];
        abrirFormEndereco(e);
      });
    });
    CS.$$("[data-excluir-endereco]", el).forEach(function (b) {
      b.addEventListener("click", function () {
        if (!b.getAttribute("data-confirmando")) {
          b.setAttribute("data-confirmando", "1");
          b.textContent = "Confirmar exclusão?";
          setTimeout(function () { if (b.isConnected) { b.removeAttribute("data-confirmando"); b.textContent = "Excluir"; } }, 5000);
          return;
        }
        b.disabled = true;
        CS.api("/api/loja/enderecos/" + encodeURIComponent(b.getAttribute("data-excluir-endereco")), { method: "DELETE" })
          .then(function () { CS.toast("Endereço excluído."); carregarEnderecos(); })
          .catch(function (e) { b.disabled = false; CS.toast(e.message, "erro"); });
      });
    });
  }

  function carregarEnderecos() {
    return CS.api("/api/loja/enderecos").then(function (raw) {
      estado.enderecos = CS.asArray(raw && (raw.enderecos || raw));
      renderEnderecos();
    }).catch(function (e) {
      var el = CS.$("#meus-enderecos");
      if (el && e.status !== 401) el.innerHTML = CS.erroHTML(e.message, true);
    });
  }

  function carregarLoja() {
    if (carregado) return;
    carregado = true;
    carregarPedidos();
    carregarFavoritos();
    carregarEnderecos();
  }

  function areaVisivel() {
    var area = CS.$("#area-cliente");
    return area && !area.classList.contains("oculto");
  }

  if (areaVisivel()) carregarLoja();
  var observador = new MutationObserver(function () {
    if (areaVisivel()) carregarLoja();
    else carregado = false;
  });
  var areaCliente = CS.$("#area-cliente");
  if (areaCliente) observador.observe(areaCliente, { attributes: true, attributeFilter: ["class"] });
  // Segurança: tenta também após o login (o observer cobre o fluxo normal).
  setTimeout(function () { if (areaVisivel()) carregarLoja(); }, 1500);
})();
