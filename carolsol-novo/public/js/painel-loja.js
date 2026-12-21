/* Sol Hair Closet — Painel da Carol: Pedidos, Produtos, Importar, Cupons.
   Expõe window.PainelLoja.carregar(aba), chamado por painel.js. */
(function () {
  "use strict";
  var CS = window.CS;

  var estado = {
    pedidos: [], pedidoAberto: null, produtos: [], categorias: [],
    cupons: [], importacoes: [], importacaoAberta: null,
    editandoProduto: null, editandoCupom: null
  };

  var ROTULOS = {
    novo: "Novo", aguardando_pagamento: "Aguardando pagamento", pago: "Pago",
    preparando: "Preparando", enviado: "Enviado", entregue: "Entregue", cancelado: "Cancelado"
  };
  var ROTULOS_IMPORTACAO = {
    aguardando_revisao: "Aguardando revisão", aprovado: "Aprovado",
    publicado: "Publicado", recusado: "Recusado"
  };

  function adminApi(caminho, opcoes) {
    return CS.api(caminho, opcoes).catch(function (e) {
      if (e && e.status === 401) { window.location.href = "/entrar"; return new Promise(function () {}); }
      throw e;
    });
  }

  function etiquetaStatus(status) {
    var mapa = {
      aguardando_pagamento: "etiqueta--aviso", pago: "etiqueta--ok", preparando: "etiqueta--cobre",
      enviado: "etiqueta--cobre", entregue: "etiqueta--ok", cancelado: "etiqueta--erro", novo: "etiqueta--aviso"
    };
    return '<span class="etiqueta ' + (mapa[status] || "") + '">' + CS.esc(ROTULOS[status] || status) + "</span>";
  }

  function enderecoTexto(e) {
    if (!e || e.retirada_salao || !e.rua) return "Retirada no salão";
    return e.rua + ", " + e.numero + (e.complemento ? " — " + e.complemento : "") +
      " · " + e.bairro + " · " + e.cidade + "/" + e.estado + " · CEP " + (e.cep_formatado || e.cep);
  }

  /* ---------------- Pedidos ---------------- */
  function carregarPedidos() {
    var el = CS.$("#loja-pedidos-lista");
    el.innerHTML = CS.carregandoHTML("Carregando pedidos…");
    var filtro = CS.$("#loja-pedidos-filtro").value;
    adminApi("/api/admin/loja/pedidos" + (filtro ? "?status=" + encodeURIComponent(filtro) : ""))
      .then(function (raw) {
        estado.pedidos = CS.asArray(raw && (raw.pedidos || raw));
        var resumo = CS.asArray(raw && raw.resumo);
        var totalValor = resumo.filter(function (r) { return r.status !== "cancelado"; })
          .reduce(function (acc, r) { return acc + CS.num(r.valor); }, 0);
        var pendentes = resumo.filter(function (r) { return r.status === "pago" || r.status === "preparando"; })
          .reduce(function (acc, r) { return acc + CS.num(r.total); }, 0);
        CS.$("#loja-pedidos-resumo").innerHTML = '<div class="resumo-numeros">' +
          '<div class="numero-card"><strong>' + estado.pedidos.length + "</strong><span>pedidos (filtro atual)</span></div>" +
          '<div class="numero-card"><strong>' + pendentes + "</strong><span>pagos/preparando</span></div>" +
          '<div class="numero-card"><strong>' + CS.fmtBRL(totalValor) + "</strong><span>vendido (sem cancelados)</span></div></div>";
        renderPedidos();
      })
      .catch(function (e) {
        el.innerHTML = CS.erroHTML(e.message, true);
        CS.ligarRetry(el, carregarPedidos);
      });
    carregarClientesLoja();
  }

  function renderPedidos() {
    var el = CS.$("#loja-pedidos-lista");
    if (!estado.pedidos.length) {
      el.innerHTML = '<div class="vazio">Nenhum pedido por aqui ainda. Quando uma cliente comprar na loja, o pedido aparece nesta lista.</div>';
      return;
    }
    el.innerHTML = '<div class="lista-itens">' + estado.pedidos.map(function (p) {
      return '<article class="item-linha"><div class="item-linha__corpo">' +
        "<h3>" + CS.esc(p.numero) + " · " + CS.esc(p.cliente_nome || "Cliente") + "</h3>" +
        '<p class="texto-suave">' + CS.esc(CS.fmtDataHora(p.criado_em)) + " · " + CS.fmtBRL(p.total) +
        (p.cliente_telefone ? " · " + CS.esc(CS.fmtTelefone(p.cliente_telefone)) : "") + "</p>" +
        etiquetaStatus(p.status) + " " +
        (p.tem_importado ? '<span class="etiqueta etiqueta--aviso">Tem importado</span> ' : "") +
        (p.rastreio ? '<span class="etiqueta">Rastreio: ' + CS.esc(p.rastreio) + "</span>" : "") +
        '</div><div class="item-linha__acoes">' +
        (p.cliente_telefone ? '<a class="btn btn--contorno btn--pequeno" href="https://wa.me/' + CS.telDigitos(p.cliente_telefone) + '" target="_blank" rel="noopener">WhatsApp</a>' : "") +
        '<button type="button" class="btn btn--pequeno" data-pedido="' + CS.esc(p.id) + '">Abrir pedido</button>' +
        "</div></article>";
    }).join("") + "</div>";
    CS.$$("[data-pedido]", el).forEach(function (b) {
      b.addEventListener("click", function () { abrirPedido(b.getAttribute("data-pedido")); });
    });
  }

  function abrirPedido(id) {
    var el = CS.$("#loja-pedido-detalhe");
    el.innerHTML = CS.carregandoHTML("Carregando o pedido…");
    el.scrollIntoView({ behavior: "smooth" });
    adminApi("/api/admin/loja/pedidos/" + encodeURIComponent(id)).then(function (raw) {
      var p = raw.pedido;
      estado.pedidoAberto = p;
      var temImportado = (p.itens || []).some(function (i) { return i.origem === "aliexpress"; });
      var checklist = p.checklist_compra || {};
      var itens = (p.itens || []).map(function (i) {
        return "<li>" + CS.esc(i.nome) + (i.variante ? " · " + CS.esc(i.variante) : "") + " × " + i.quantidade +
          " — " + CS.fmtBRL(i.subtotal) + (i.origem === "aliexpress" ? ' <span class="etiqueta etiqueta--aviso">Importado</span>' : "") +
          (i.atacado_aplicado ? ' <span class="etiqueta etiqueta--ok">Atacado</span>' : "") + "</li>";
      }).join("");
      var movimentos = CS.asArray(raw.movimentos_estoque).map(function (m) {
        return "<li>" + CS.esc(m.tipo) + " " + (m.quantidade > 0 ? "+" : "") + m.quantidade +
          " (" + m.estoque_antes + " → " + m.estoque_depois + ") · " + CS.esc(m.motivo || "") + "</li>";
      }).join("");

      el.innerHTML = '<div class="resumo"><h3>Pedido ' + CS.esc(p.numero) + " — " + CS.esc(p.cliente ? p.cliente.nome : "") + "</h3>" +
        "<p>" + etiquetaStatus(p.status) + ' <span class="texto-suave">' + CS.esc(CS.fmtDataHora(p.criado_em)) + "</span></p>" +
        (p.cliente ? "<p>WhatsApp: " + CS.esc(CS.fmtTelefone(p.cliente.telefone)) +
          ' · <a href="https://wa.me/' + CS.telDigitos(p.cliente.telefone) + '" target="_blank" rel="noopener">Conversar</a></p>' : "") +
        '<ul class="pedido-itens">' + itens + "</ul>" +
        '<div class="totais__linha"><span>Produtos</span><span>' + CS.fmtBRL(p.subtotal) + "</span></div>" +
        (p.desconto_cupom > 0 ? '<div class="totais__linha"><span>Cupom ' + CS.esc(p.cupom_codigo || "") + '</span><span>−' + CS.fmtBRL(p.desconto_cupom) + "</span></div>" : "") +
        (p.desconto_pix > 0 ? '<div class="totais__linha"><span>Pix −5%</span><span>−' + CS.fmtBRL(p.desconto_pix) + "</span></div>" : "") +
        '<div class="totais__linha"><span>Frete</span><span>' + (p.frete > 0 ? CS.fmtBRL(p.frete) : "Grátis") + "</span></div>" +
        '<div class="totais__linha totais__total"><span>Total</span><span>' + CS.fmtBRL(p.total) + "</span></div>" +
        "<p class='mt-1'><strong>Entrega:</strong> " + CS.esc(enderecoTexto(p.endereco)) + "</p>" +
        '<div id="pedido-erro"></div>' +
        '<div class="linha-campos linha-campos--2">' +
        '<div class="campo"><label for="ped-rastreio">Código de rastreio</label><input type="text" id="ped-rastreio" value="' + CS.esc(p.rastreio || "") + '" placeholder="Ex.: AA123456789BR"></div>' +
        '<div class="campo"><label for="ped-proximo">Próxima etapa</label><input type="text" id="ped-proximo" value="' + CS.esc(p.proximo_status ? ROTULOS[p.proximo_status] : "— (última etapa)") + '" disabled></div></div>' +
        '<div class="modal__acoes">' +
        (p.proximo_status ? '<button type="button" class="btn" id="btn-avancar-pedido">Avançar para “' + CS.esc(ROTULOS[p.proximo_status]) + '”</button>' : "") +
        (p.pode_cancelar ? '<button type="button" class="btn btn--perigo" id="btn-cancelar-pedido">Cancelar pedido (devolve estoque)</button>' : "") +
        '<button type="button" class="btn btn--contorno" id="btn-fechar-pedido">Fechar</button></div>' +
        (temImportado ?
          '<h3 class="mt-3">Compra no fornecedor (só você vê)</h3>' +
          '<p class="texto-suave">A cliente nunca vê o fornecedor. Compre manualmente no AliExpress e registre aqui.</p>' +
          '<div class="campo"><label for="ped-fornecedor-link">Link do produto no fornecedor</label><input type="url" id="ped-fornecedor-link" value="' + CS.esc(p.fornecedor_link || "") + '"></div>' +
          (p.fornecedor_link ? '<p><a class="btn btn--contorno btn--pequeno" href="' + CS.esc(p.fornecedor_link) + '" target="_blank" rel="noopener">Abrir no AliExpress ↗</a></p>' : "") +
          '<div class="campo"><label for="ped-fornecedor-pedido">Número do pedido no fornecedor</label><input type="text" id="ped-fornecedor-pedido" value="' + CS.esc(p.fornecedor_pedido || "") + '" placeholder="Ex.: 8123456789012345"></div>' +
          '<label class="check-grande"><input type="checkbox" id="chk-comprado"' + (checklist.comprado ? " checked" : "") + '><span><span class="check-grande__titulo">Comprei no fornecedor</span></span></label>' +
          '<label class="check-grande"><input type="checkbox" id="chk-pago"' + (checklist.pago_fornecedor ? " checked" : "") + '><span><span class="check-grande__titulo">Paguei o fornecedor</span></span></label>' +
          '<div class="campo"><label for="chk-rastreio-fornecedor">Rastreio do fornecedor</label><input type="text" id="chk-rastreio-fornecedor" value="' + CS.esc(checklist.rastreio_fornecedor || "") + '"></div>' +
          '<div class="campo"><label for="chk-obs">Observação da compra</label><input type="text" id="chk-obs" value="' + CS.esc(checklist.observacao || "") + '"></div>' +
          '<button type="button" class="btn" id="btn-salvar-fornecedor">Salvar compra no fornecedor</button>'
          : "") +
        (movimentos ? '<h3 class="mt-3">Movimentos de estoque deste pedido</h3><ul class="pedido-itens">' + movimentos + "</ul>" : "") +
        "</div>";

      CS.$("#btn-fechar-pedido").addEventListener("click", function () { el.innerHTML = ""; });
      var btnAvancar = CS.$("#btn-avancar-pedido");
      if (btnAvancar) btnAvancar.addEventListener("click", function () {
        btnAvancar.disabled = true;
        adminApi("/api/admin/loja/pedidos/" + encodeURIComponent(p.id) + "/status", {
          method: "POST",
          body: { status: p.proximo_status, rastreio: CS.$("#ped-rastreio").value.trim() || null }
        }).then(function () {
          CS.toast("Pedido avançou para “" + ROTULOS[p.proximo_status] + "”.");
          carregarPedidos();
          abrirPedido(p.id);
        }).catch(function (e) {
          btnAvancar.disabled = false;
          CS.$("#pedido-erro").innerHTML = CS.erroHTML(e.message, false);
        });
      });
      var btnCancelar = CS.$("#btn-cancelar-pedido");
      if (btnCancelar) btnCancelar.addEventListener("click", function () {
        if (!btnCancelar.getAttribute("data-confirmando")) {
          btnCancelar.setAttribute("data-confirmando", "1");
          btnCancelar.textContent = "Confirmar cancelamento?";
          setTimeout(function () { if (btnCancelar.isConnected) { btnCancelar.removeAttribute("data-confirmando"); btnCancelar.textContent = "Cancelar pedido (devolve estoque)"; } }, 6000);
          return;
        }
        btnCancelar.disabled = true;
        adminApi("/api/admin/loja/pedidos/" + encodeURIComponent(p.id) + "/status", {
          method: "POST", body: { status: "cancelado" }
        }).then(function () {
          CS.toast("Pedido cancelado e estoque devolvido.");
          carregarPedidos();
          abrirPedido(p.id);
        }).catch(function (e) {
          btnCancelar.disabled = false;
          CS.$("#pedido-erro").innerHTML = CS.erroHTML(e.message, false);
        });
      });
      var btnFornecedor = CS.$("#btn-salvar-fornecedor");
      if (btnFornecedor) btnFornecedor.addEventListener("click", function () {
        btnFornecedor.disabled = true;
        adminApi("/api/admin/loja/pedidos/" + encodeURIComponent(p.id) + "/fornecedor", {
          method: "PUT",
          body: {
            fornecedor_link: CS.$("#ped-fornecedor-link").value.trim(),
            fornecedor_pedido: CS.$("#ped-fornecedor-pedido").value.trim(),
            rastreio: CS.$("#ped-rastreio").value.trim() || null,
            checklist_compra: {
              comprado: CS.$("#chk-comprado").checked,
              pago_fornecedor: CS.$("#chk-pago").checked,
              rastreio_fornecedor: CS.$("#chk-rastreio-fornecedor").value.trim(),
              observacao: CS.$("#chk-obs").value.trim()
            }
          }
        }).then(function () {
          CS.toast("Compra no fornecedor registrada!");
          abrirPedido(p.id);
        }).catch(function (e) {
          btnFornecedor.disabled = false;
          CS.$("#pedido-erro").innerHTML = CS.erroHTML(e.message, false);
        });
      });
    }).catch(function (e) {
      el.innerHTML = CS.erroHTML(e.message, true);
      CS.ligarRetry(el, function () { abrirPedido(id); });
    });
  }

  function carregarClientesLoja() {
    var el = CS.$("#loja-clientes-lista");
    if (!el) return;
    adminApi("/api/admin/loja/clientes").then(function (raw) {
      var clientes = CS.asArray(raw && (raw.clientes || raw));
      var compradores = clientes.filter(function (c) { return CS.num(c.total_pedidos) > 0 || c.profissional; });
      if (!compradores.length) {
        el.innerHTML = '<div class="vazio">Nenhuma cliente da loja ainda. Quem comprar aparece aqui com o total gasto.</div>';
        return;
      }
      el.innerHTML = '<div class="lista-itens">' + compradores.map(function (c) {
        return '<article class="item-linha"><div class="item-linha__corpo"><h3>' + CS.esc(c.nome) + "</h3>" +
          '<p class="texto-suave">' + CS.esc(CS.fmtTelefone(c.telefone)) + " · " + c.total_pedidos +
          (Number(c.total_pedidos) === 1 ? " pedido" : " pedidos") + " · gasto " + CS.fmtBRL(c.total_gasto) + "</p></div>" +
          '<div class="item-linha__acoes"><label class="interruptor"><input type="checkbox" data-profissional="' + CS.esc(c.id) + '"' +
          (c.profissional ? " checked" : "") + "> Profissional (atacado)</label></div></article>";
      }).join("") + "</div>";
      CS.$$("[data-profissional]", el).forEach(function (input) {
        input.addEventListener("change", function () {
          input.disabled = true;
          adminApi("/api/admin/clientes/" + encodeURIComponent(input.getAttribute("data-profissional")) + "/profissional", {
            method: "PATCH", body: { profissional: input.checked }
          }).then(function () {
            input.disabled = false;
            CS.toast(input.checked ? "Cliente marcada como profissional: já vê o atacado." : "Atacado desativado para esta cliente.");
          }).catch(function (e) {
            input.disabled = false;
            input.checked = !input.checked;
            CS.toast(e.message, "erro");
          });
        });
      });
    }).catch(function (e) {
      el.innerHTML = CS.erroHTML(e.message, true);
      CS.ligarRetry(el, carregarClientesLoja);
    });
  }

  CS.$("#loja-pedidos-filtro").addEventListener("change", carregarPedidos);

  /* ---------------- Produtos ---------------- */
  function nomeCategoriaLoja(id) {
    var c = estado.categorias.filter(function (x) { return String(x.id) === String(id); })[0];
    return c ? c.nome : "Sem categoria";
  }

  function carregarProdutos() {
    var el = CS.$("#loja-produtos-lista");
    el.innerHTML = CS.carregandoHTML("Carregando produtos…");
    adminApi("/api/admin/loja/produtos").then(function (raw) {
      estado.produtos = CS.asArray(raw && (raw.produtos || raw));
      estado.categorias = CS.asArray(raw && raw.categorias);
      renderProdutos();
      renderCategoriasLoja();
      preencherSelectsCategoria();
    }).catch(function (e) {
      el.innerHTML = CS.erroHTML(e.message, true);
      CS.ligarRetry(el, carregarProdutos);
    });
  }

  function estoqueTotal(p) {
    if (p.origem === "aliexpress") return "sob encomenda";
    var variantes = (p.variantes || []).filter(function (v) { return v.ativo !== false; });
    if (variantes.length) return variantes.reduce(function (acc, v) { return acc + CS.num(v.estoque); }, 0) + " un. (opções)";
    return CS.num(p.estoque) + " un.";
  }

  function renderProdutos() {
    var el = CS.$("#loja-produtos-lista");
    if (!estado.produtos.length) {
      el.innerHTML = '<div class="vazio">Nenhum produto ainda. Cadastre o primeiro no formulário abaixo.</div>';
      return;
    }
    function bloco(titulo, lista) {
      if (!lista.length) return "";
      return "<h3>" + titulo + '</h3><div class="lista-itens">' + lista.map(function (p) {
        var foto = Array.isArray(p.fotos) && p.fotos[0] ? p.fotos[0] : "";
        return '<article class="item-linha">' +
          (foto ? '<img src="' + CS.esc(foto) + '" alt="" style="width:56px;height:70px;object-fit:cover;border-radius:10px">' : "") +
          '<div class="item-linha__corpo"><h3>' + CS.esc(p.nome) + "</h3>" +
          '<p class="texto-suave">' + CS.esc(nomeCategoriaLoja(p.categoria_id)) + " · " + CS.fmtBRL(p.preco) +
          " · estoque: " + CS.esc(estoqueTotal(p)) + " · prazo " + p.prazo_entrega_dias_min + "–" + p.prazo_entrega_dias_max + " dias</p>" +
          '<span class="etiqueta' + (p.status === "ativo" ? " etiqueta--ok" : p.status === "rascunho" ? " etiqueta--aviso" : " etiqueta--erro") + '">' + CS.esc(p.status) + "</span> " +
          (p.destaque ? '<span class="etiqueta etiqueta--cobre">Destaque</span> ' : "") +
          (p.atacado_preco != null ? '<span class="etiqueta">Atacado ' + CS.fmtBRL(p.atacado_preco) + " (≥" + p.atacado_qtd_min + ")</span>" : "") +
          '</div><div class="item-linha__acoes">' +
          (p.origem === "fisico" ? '<button type="button" class="btn btn--contorno btn--pequeno" data-estoque="' + CS.esc(p.id) + '">Ajustar estoque</button>' : "") +
          '<button type="button" class="btn btn--contorno btn--pequeno" data-editar-produto="' + CS.esc(p.id) + '">Editar</button>' +
          '<button type="button" class="btn btn--perigo btn--pequeno" data-excluir-produto="' + CS.esc(p.id) + '">Excluir</button>' +
          "</div></article>";
      }).join("") + "</div>";
    }
    el.innerHTML =
      bloco("Estoque do salão", estado.produtos.filter(function (p) { return p.origem === "fisico"; })) +
      bloco("Importados (sob encomenda)", estado.produtos.filter(function (p) { return p.origem === "aliexpress"; }));

    CS.$$("[data-editar-produto]", el).forEach(function (b) {
      b.addEventListener("click", function () {
        var p = estado.produtos.filter(function (x) { return String(x.id) === b.getAttribute("data-editar-produto"); })[0];
        if (p) editarProduto(p);
      });
    });
    CS.$$("[data-excluir-produto]", el).forEach(function (b) {
      b.addEventListener("click", function () {
        if (!b.getAttribute("data-confirmando")) {
          b.setAttribute("data-confirmando", "1");
          b.textContent = "Confirmar?";
          setTimeout(function () { if (b.isConnected) { b.removeAttribute("data-confirmando"); b.textContent = "Excluir"; } }, 5000);
          return;
        }
        b.disabled = true;
        adminApi("/api/admin/loja/produtos/" + encodeURIComponent(b.getAttribute("data-excluir-produto")), { method: "DELETE" })
          .then(function (r) { CS.toast(r.aviso || "Produto excluído."); carregarProdutos(); })
          .catch(function (e) { b.disabled = false; CS.toast(e.message, "erro"); });
      });
    });
    CS.$$("[data-estoque]", el).forEach(function (b) {
      b.addEventListener("click", function () {
        var p = estado.produtos.filter(function (x) { return String(x.id) === b.getAttribute("data-estoque"); })[0];
        if (p) abrirAjusteEstoque(p);
      });
    });
  }

  function abrirAjusteEstoque(p) {
    var variantes = (p.variantes || []).filter(function (v) { return v.ativo !== false; });
    var opcoes = variantes.length
      ? '<div class="campo"><label for="est-variante">Opção</label><select id="est-variante">' +
        variantes.map(function (v) { return '<option value="' + CS.esc(v.id) + '">' + CS.esc(v.nome) + " — atual: " + v.estoque + "</option>"; }).join("") + "</select></div>"
      : '<p>Estoque atual: <strong>' + CS.num(p.estoque) + " un.</strong></p>";
    var raiz = CS.$("#modal-raiz");
    raiz.innerHTML = '<div class="modal-fundo" role="dialog" aria-modal="true"><div class="modal">' +
      "<h3>Ajustar estoque</h3><p class='passo-sub'>" + CS.esc(p.nome) + "</p>" +
      '<div id="estoque-erro"></div>' + opcoes +
      '<div class="campo"><label for="est-quantidade">Quantidade do ajuste (ex.: +10 entrada, −2 saída)</label>' +
      '<input type="number" id="est-quantidade" step="1" inputmode="numeric" placeholder="Ex.: 10 ou -2"></div>' +
      '<div class="campo"><label for="est-motivo">Motivo</label><input type="text" id="est-motivo" placeholder="Ex.: chegou reposição, venda no salão…"></div>' +
      '<div class="modal__acoes"><button type="button" class="btn" id="btn-salvar-estoque">Salvar ajuste</button>' +
      '<button type="button" class="btn btn--contorno" id="btn-cancelar-estoque">Voltar</button></div></div></div>';
    CS.$("#btn-cancelar-estoque").addEventListener("click", function () { raiz.innerHTML = ""; });
    CS.$(".modal-fundo").addEventListener("click", function (e) { if (e.target === this) raiz.innerHTML = ""; });
    CS.$("#btn-salvar-estoque").addEventListener("click", function () {
      var btn = this;
      btn.disabled = true;
      adminApi("/api/admin/loja/produtos/" + encodeURIComponent(p.id) + "/estoque", {
        method: "POST",
        body: {
          variante_id: variantes.length ? CS.$("#est-variante").value : null,
          quantidade: Number(CS.$("#est-quantidade").value),
          motivo: CS.$("#est-motivo").value.trim() || "Ajuste manual no painel"
        }
      }).then(function (r) {
        raiz.innerHTML = "";
        CS.toast("Estoque atualizado: agora são " + r.estoque + " un.");
        carregarProdutos();
      }).catch(function (e) {
        btn.disabled = false;
        CS.$("#estoque-erro").innerHTML = CS.erroHTML(e.message, false);
      });
    });
  }

  function linhaVarianteHTML(v) {
    v = v || { nome: "", preco: "", estoque: "" };
    return '<div class="ajuste-linha" data-variante-linha>' +
      '<div><label>Opção (cor/comprimento/gramas)</label><input type="text" data-var-nome value="' + CS.esc(v.nome) + '" placeholder="Ex.: Preto · 60cm · 150g"></div>' +
      '<div><label>Preço (R$, vazio = preço do produto)</label><input type="number" data-var-preco min="0" step="0.01" inputmode="decimal" value="' + CS.esc(v.preco == null ? "" : v.preco) + '"></div>' +
      '<div><label>Estoque</label><input type="number" data-var-estoque min="0" step="1" inputmode="numeric" value="' + CS.esc(v.estoque == null ? "" : v.estoque) + '"></div>' +
      '<input type="hidden" data-var-id value="' + CS.esc(v.id || "") + '">' +
      '<button type="button" class="btn btn--perigo btn--pequeno" data-var-remover>Remover</button></div>';
  }

  function ligarRemoverVariantes() {
    CS.$$("[data-var-remover]").forEach(function (b) {
      b.addEventListener("click", function () { b.closest("[data-variante-linha]").remove(); });
    });
  }

  CS.$("#btn-variante-add").addEventListener("click", function () {
    CS.$("#lp-variantes-lista").insertAdjacentHTML("beforeend", linhaVarianteHTML());
    ligarRemoverVariantes();
  });

  function preencherSelectsCategoria() {
    var opcoes = estado.categorias.map(function (c) {
      return '<option value="' + CS.esc(c.id) + '">' + CS.esc(c.nome) + "</option>";
    }).join("");
    CS.$("#lp-categoria").innerHTML = opcoes || '<option value="">Crie uma categoria abaixo</option>';
    CS.$("#imp-categoria").innerHTML = '<option value="">Sem categoria</option>' + opcoes;
  }

  function renderCategoriasLoja() {
    var el = CS.$("#loja-categorias-lista");
    if (!estado.categorias.length) {
      el.innerHTML = '<div class="vazio">Nenhuma categoria da loja ainda.</div>';
      return;
    }
    el.innerHTML = '<div class="lista-itens">' + estado.categorias.map(function (c) {
      var qtd = estado.produtos.filter(function (p) { return String(p.categoria_id) === String(c.id); }).length;
      return '<article class="item-linha"><div class="item-linha__corpo"><strong>' + CS.esc(c.nome) + "</strong>" +
        ' <span class="texto-suave">· ' + qtd + (qtd === 1 ? " produto" : " produtos") + "</span></div>" +
        '<div class="item-linha__acoes"><button type="button" class="btn btn--perigo btn--pequeno" data-excluir-cat-loja="' + CS.esc(c.id) + '">Excluir</button></div></article>';
    }).join("") + "</div>";
    CS.$$("[data-excluir-cat-loja]", el).forEach(function (b) {
      b.addEventListener("click", function () {
        if (!b.getAttribute("data-confirmando")) {
          b.setAttribute("data-confirmando", "1");
          b.textContent = "Confirmar?";
          setTimeout(function () { if (b.isConnected) { b.removeAttribute("data-confirmando"); b.textContent = "Excluir"; } }, 5000);
          return;
        }
        b.disabled = true;
        adminApi("/api/admin/loja/categorias/" + encodeURIComponent(b.getAttribute("data-excluir-cat-loja")), { method: "DELETE" })
          .then(function () { CS.toast("Categoria excluída."); carregarProdutos(); })
          .catch(function (e) { b.disabled = false; CS.toast(e.message, "erro"); });
      });
    });
  }

  CS.$("#btn-nova-categoria-loja").addEventListener("click", function () {
    var nome = CS.$("#nova-categoria-loja").value.trim();
    if (!nome) { CS.toast("Digite o nome da categoria.", "erro"); return; }
    var btn = this;
    btn.disabled = true;
    adminApi("/api/admin/loja/categorias", { method: "POST", body: { nome: nome } })
      .then(function () {
        btn.disabled = false;
        CS.$("#nova-categoria-loja").value = "";
        CS.toast("Categoria criada!");
        carregarProdutos();
      })
      .catch(function (e) { btn.disabled = false; CS.toast(e.message, "erro"); });
  });

  function limparFormProduto() {
    estado.editandoProduto = null;
    CS.$("#titulo-form-produto").textContent = "Novo produto";
    CS.$("#btn-salvar-produto-loja").textContent = "Salvar produto";
    CS.$("#form-produto-loja").reset();
    CS.$("#produto-loja-erro").innerHTML = "";
    CS.$("#lp-variantes-lista").innerHTML = linhaVarianteHTML();
    ligarRemoverVariantes();
    preencherSelectsCategoria();
  }

  CS.$("#btn-limpar-produto-loja").addEventListener("click", limparFormProduto);

  function editarProduto(p) {
    limparFormProduto();
    estado.editandoProduto = p.id;
    CS.$("#titulo-form-produto").textContent = "Editar produto";
    CS.$("#btn-salvar-produto-loja").textContent = "Salvar alterações";
    CS.$("#lp-nome").value = p.nome || "";
    CS.$("#lp-categoria").value = p.categoria_id || "";
    CS.$("#lp-origem").value = p.origem || "fisico";
    CS.$("#lp-descricao").value = p.descricao || "";
    CS.$("#lp-preco").value = p.preco == null ? "" : p.preco;
    CS.$("#lp-promocional").value = p.preco_promocional == null ? "" : p.preco_promocional;
    CS.$("#lp-foto").value = Array.isArray(p.fotos) && p.fotos[0] ? p.fotos[0] : "";
    CS.$("#lp-prazo-min").value = p.prazo_entrega_dias_min == null ? "" : p.prazo_entrega_dias_min;
    CS.$("#lp-prazo-max").value = p.prazo_entrega_dias_max == null ? "" : p.prazo_entrega_dias_max;
    CS.$("#lp-status").value = p.status || "rascunho";
    CS.$("#lp-atacado-preco").value = p.atacado_preco == null ? "" : p.atacado_preco;
    CS.$("#lp-atacado-qtd").value = p.atacado_qtd_min == null ? "" : p.atacado_qtd_min;
    CS.$("#lp-fornecedor").value = p.fornecedor_link || "";
    CS.$("#lp-estoque").value = p.estoque == null ? "" : p.estoque;
    CS.$("#lp-destaque").checked = p.destaque === true;
    var variantes = (p.variantes || []).filter(function (v) { return v.ativo !== false; });
    CS.$("#lp-variantes-lista").innerHTML = variantes.length
      ? variantes.map(function (v) { return linhaVarianteHTML({ id: v.id, nome: v.nome, preco: v.preco, estoque: v.estoque }); }).join("")
      : linhaVarianteHTML();
    ligarRemoverVariantes();
    CS.$("#form-produto-loja").scrollIntoView({ behavior: "smooth" });
  }

  CS.$("#form-produto-loja").addEventListener("submit", function (e) {
    e.preventDefault();
    var erroEl = CS.$("#produto-loja-erro");
    var nome = CS.$("#lp-nome").value.trim();
    if (!nome) { erroEl.innerHTML = CS.erroHTML("Dê um nome ao produto.", false); return; }
    var variantes = CS.$$("[data-variante-linha]").map(function (linha) {
      return {
        id: CS.$("[data-var-id]", linha).value || null,
        nome: CS.$("[data-var-nome]", linha).value.trim(),
        preco: CS.$("[data-var-preco]", linha).value === "" ? null : Number(CS.$("[data-var-preco]", linha).value),
        estoque: Number(CS.$("[data-var-estoque]", linha).value) || 0
      };
    }).filter(function (v) { return v.nome; });
    var payload = {
      nome: nome,
      categoria_id: CS.$("#lp-categoria").value || null,
      origem: CS.$("#lp-origem").value,
      descricao: CS.$("#lp-descricao").value.trim(),
      preco: Number(CS.$("#lp-preco").value),
      preco_promocional: CS.$("#lp-promocional").value === "" ? null : Number(CS.$("#lp-promocional").value),
      fotos: CS.$("#lp-foto").value.trim() ? [CS.$("#lp-foto").value.trim()] : [],
      prazo_entrega_dias_min: CS.$("#lp-prazo-min").value === "" ? null : Number(CS.$("#lp-prazo-min").value),
      prazo_entrega_dias_max: CS.$("#lp-prazo-max").value === "" ? null : Number(CS.$("#lp-prazo-max").value),
      status: CS.$("#lp-status").value,
      atacado_preco: CS.$("#lp-atacado-preco").value === "" ? null : Number(CS.$("#lp-atacado-preco").value),
      atacado_qtd_min: CS.$("#lp-atacado-qtd").value === "" ? null : Number(CS.$("#lp-atacado-qtd").value),
      fornecedor_link: CS.$("#lp-fornecedor").value.trim() || null,
      estoque: Number(CS.$("#lp-estoque").value) || 0,
      destaque: CS.$("#lp-destaque").checked,
      variantes: variantes
    };
    erroEl.innerHTML = "";
    var btn = CS.$("#btn-salvar-produto-loja");
    btn.disabled = true;
    btn.textContent = "Salvando…";
    var req = estado.editandoProduto
      ? adminApi("/api/admin/loja/produtos/" + encodeURIComponent(estado.editandoProduto), { method: "PUT", body: payload })
      : adminApi("/api/admin/loja/produtos", { method: "POST", body: payload });
    req.then(function () {
      btn.disabled = false;
      CS.toast(estado.editandoProduto ? "Produto atualizado!" : "Produto criado!");
      limparFormProduto();
      carregarProdutos();
    }).catch(function (e2) {
      btn.disabled = false;
      btn.textContent = estado.editandoProduto ? "Salvar alterações" : "Salvar produto";
      erroEl.innerHTML = CS.erroHTML(e2.message, false);
    });
  });

  /* ---------------- Importações ---------------- */
  function carregarImportacoes() {
    var el = CS.$("#importacoes-lista");
    el.innerHTML = CS.carregandoHTML("Carregando a fila…");
    adminApi("/api/admin/loja/importacoes").then(function (raw) {
      estado.importacoes = CS.asArray(raw && (raw.importacoes || raw));
      estado.categorias = CS.asArray(raw && raw.categorias);
      if (raw && raw.aviso_manual) {
        CS.$("#importacao-aviso").innerHTML = '<p class="alerta alerta--info">' + CS.esc(raw.aviso_manual) + "</p>";
      }
      preencherSelectsCategoria();
      renderImportacoes();
    }).catch(function (e) {
      el.innerHTML = CS.erroHTML(e.message, true);
      CS.ligarRetry(el, carregarImportacoes);
    });
  }

  function renderImportacoes() {
    var el = CS.$("#importacoes-lista");
    if (!estado.importacoes.length) {
      el.innerHTML = '<div class="vazio">Fila vazia. Cole o link de um produto do AliExpress acima para começar.</div>';
      return;
    }
    el.innerHTML = '<div class="lista-itens">' + estado.importacoes.map(function (i) {
      return '<article class="item-linha"><div class="item-linha__corpo">' +
        "<h3>" + CS.esc(i.titulo_pt || i.titulo_original || "Produto importado") + "</h3>" +
        '<p class="texto-suave">Custo ' + CS.fmtBRL(i.custo) + " + frete " + CS.fmtBRL(i.frete) +
        " · margem " + i.margem_pct + "% · <strong>preço final " + CS.fmtBRL(i.preco_final) + "</strong></p>" +
        '<span class="etiqueta' + (i.status === "publicado" ? " etiqueta--ok" : i.status === "recusado" ? " etiqueta--erro" : " etiqueta--aviso") + '">' +
        CS.esc(ROTULOS_IMPORTACAO[i.status] || i.status) + "</span>" +
        '</div><div class="item-linha__acoes">' +
        '<a class="btn btn--contorno btn--pequeno" href="' + CS.esc(i.link) + '" target="_blank" rel="noopener">Ver no AliExpress ↗</a>' +
        '<button type="button" class="btn btn--pequeno" data-importacao="' + CS.esc(i.id) + '">' +
        (i.status === "publicado" ? "Ver revisão" : "Revisar e publicar") + "</button>" +
        "</div></article>";
    }).join("") + "</div>";
    CS.$$("[data-importacao]", el).forEach(function (b) {
      b.addEventListener("click", function () { abrirImportacao(b.getAttribute("data-importacao")); });
    });
  }

  function htmlComponentes(c) {
    if (!c) return "";
    return '<div class="resumo"><h3>Como o preço final é formado</h3>' +
      '<div class="totais__linha"><span>Custo do produto</span><span>' + CS.fmtBRL(c.custo) + "</span></div>" +
      '<div class="totais__linha"><span>Frete internacional</span><span>' + CS.fmtBRL(c.frete) + "</span></div>" +
      '<div class="totais__linha"><span>Imposto estimado</span><span>' + CS.fmtBRL(c.imposto) + "</span></div>" +
      '<div class="totais__linha"><span>Taxa de pagamento</span><span>' + CS.fmtBRL(c.taxa_pagamento) + "</span></div>" +
      '<div class="totais__linha"><span>Sua margem</span><span>' + CS.fmtBRL(c.margem) + "</span></div>" +
      '<div class="totais__linha totais__total"><span>Preço final na loja</span><span data-preco-final>' + CS.fmtBRL(c.preco_final) + "</span></div>" +
      '<p class="texto-suave">Os componentes somam exatamente o preço final. A cliente vê só o preço final e o prazo — nunca o custo nem o fornecedor.</p></div>';
  }

  function abrirImportacao(id) {
    var i = estado.importacoes.filter(function (x) { return String(x.id) === String(id); })[0];
    if (!i) return;
    estado.importacaoAberta = i;
    var el = CS.$("#importacao-detalhe");
    var fotos = Array.isArray(i.fotos) ? i.fotos : [];
    el.innerHTML = '<div class="resumo"><h3>Revisão da importação</h3>' +
      '<div id="revisao-erro"></div>' +
      (i.titulo_original ? '<p class="texto-suave">Título original: ' + CS.esc(i.titulo_original) + "</p>" : "") +
      (i.metadados && i.metadados.extracao === "pagina_publica"
        ? '<p class="alerta alerta--info">Título/foto lidos da página pública do link. Confira tudo antes de publicar.</p>'
        : '<p class="alerta alerta--aviso">Preenchimento manual: a página do link não pôde ser lida automaticamente. Confira título, fotos, custo e frete.</p>') +
      (fotos.length ? '<p><img src="' + CS.esc(fotos[0]) + '" alt="" style="max-width:220px;border-radius:12px"></p>' : "") +
      '<div class="campo"><label for="rev-titulo">Título em português (aparece na loja)</label><input type="text" id="rev-titulo" value="' + CS.esc(i.titulo_pt || "") + '"></div>' +
      '<div class="campo"><label for="rev-descricao">Descrição em português</label><textarea id="rev-descricao">' + CS.esc(i.descricao_pt || "") + "</textarea></div>" +
      '<div class="campo"><label for="rev-foto">Foto principal (endereço)</label><input type="url" id="rev-foto" value="' + CS.esc(fotos[0] || "") + '"></div>' +
      '<div class="linha-campos linha-campos--3">' +
      '<div class="campo"><label for="rev-custo">Custo (R$)</label><input type="number" id="rev-custo" min="0" step="0.01" inputmode="decimal" value="' + CS.esc(i.custo) + '"></div>' +
      '<div class="campo"><label for="rev-frete">Frete (R$)</label><input type="number" id="rev-frete" min="0" step="0.01" inputmode="decimal" value="' + CS.esc(i.frete) + '"></div>' +
      '<div class="campo"><label for="rev-margem">Margem (%)</label><input type="number" id="rev-margem" min="0" step="0.5" inputmode="decimal" value="' + CS.esc(i.margem_pct) + '"></div></div>' +
      '<div class="linha-campos linha-campos--3">' +
      '<div class="campo"><label for="rev-imposto">Imposto (%)</label><input type="number" id="rev-imposto" min="0" step="0.5" inputmode="decimal" value="' + CS.esc(i.imposto_pct) + '"></div>' +
      '<div class="campo"><label for="rev-taxa">Taxa pagamento (%)</label><input type="number" id="rev-taxa" min="0" step="0.5" inputmode="decimal" value="' + CS.esc(i.taxa_pagamento_pct) + '"></div>' +
      '<div class="campo"><label for="rev-categoria">Categoria</label><select id="rev-categoria"><option value="">Sem categoria</option>' +
      estado.categorias.map(function (c) {
        return '<option value="' + CS.esc(c.id) + '"' + (String(i.categoria_id) === String(c.id) ? " selected" : "") + ">" + CS.esc(c.nome) + "</option>";
      }).join("") + "</select></div></div>" +
      '<div class="linha-campos linha-campos--2">' +
      '<div class="campo"><label for="rev-prazo-min">Prazo mínimo (dias)</label><input type="number" id="rev-prazo-min" min="0" step="1" inputmode="numeric" value="' + CS.esc(i.prazo_dias_min) + '"></div>' +
      '<div class="campo"><label for="rev-prazo-max">Prazo máximo (dias)</label><input type="number" id="rev-prazo-max" min="0" step="1" inputmode="numeric" value="' + CS.esc(i.prazo_dias_max) + '"></div></div>' +
      '<div id="rev-componentes">' + htmlComponentes(i.componentes) + "</div>" +
      '<div class="modal__acoes">' +
      '<button type="button" class="btn btn--contorno" id="btn-salvar-revisao">Salvar revisão (recalcula o preço)</button>' +
      (i.status !== "publicado" ? '<button type="button" class="btn" id="btn-publicar-importacao">Publicar na loja (1 clique)</button>' : "") +
      (i.status !== "publicado" ? '<button type="button" class="btn btn--perigo" id="btn-recusar-importacao">Recusar</button>' : "") +
      '<button type="button" class="btn btn--contorno" id="btn-fechar-importacao">Fechar</button></div>' +
      (i.status === "publicado" && i.produto_id ? '<p class="alerta alerta--ok">Produto publicado! Edite preço e fotos na aba Loja · Produtos.</p>' : "") +
      "</div>";
    el.scrollIntoView({ behavior: "smooth" });

    function lerRevisao() {
      var foto = CS.$("#rev-foto").value.trim();
      return {
        titulo_pt: CS.$("#rev-titulo").value.trim(),
        descricao_pt: CS.$("#rev-descricao").value.trim(),
        fotos: foto ? [foto] : [],
        custo: Number(CS.$("#rev-custo").value) || 0,
        frete: Number(CS.$("#rev-frete").value) || 0,
        margem_pct: Number(CS.$("#rev-margem").value) || 0,
        imposto_pct: Number(CS.$("#rev-imposto").value) || 0,
        taxa_pagamento_pct: Number(CS.$("#rev-taxa").value) || 0,
        categoria_id: CS.$("#rev-categoria").value || null,
        prazo_dias_min: Number(CS.$("#rev-prazo-min").value) || 15,
        prazo_dias_max: Number(CS.$("#rev-prazo-max").value) || 25
      };
    }

    CS.$("#btn-fechar-importacao").addEventListener("click", function () { el.innerHTML = ""; });
    CS.$("#btn-salvar-revisao").addEventListener("click", function () {
      var btn = this;
      btn.disabled = true;
      adminApi("/api/admin/loja/importacoes/" + encodeURIComponent(i.id), { method: "PUT", body: lerRevisao() })
        .then(function (r) {
          btn.disabled = false;
          CS.$("#rev-componentes").innerHTML = htmlComponentes(r.calculo || r.importacao.componentes);
          CS.toast("Revisão salva! Preço final recalculado: " + CS.fmtBRL(r.importacao.preco_final));
          carregarImportacoes();
        })
        .catch(function (e) {
          btn.disabled = false;
          CS.$("#revisao-erro").innerHTML = CS.erroHTML(e.message, false);
        });
    });
    var btnPublicar = CS.$("#btn-publicar-importacao");
    if (btnPublicar) btnPublicar.addEventListener("click", function () {
      btnPublicar.disabled = true;
      btnPublicar.textContent = "Publicando…";
      adminApi("/api/admin/loja/importacoes/" + encodeURIComponent(i.id), { method: "PUT", body: lerRevisao() })
        .then(function () {
          return adminApi("/api/admin/loja/importacoes/" + encodeURIComponent(i.id) + "/publicar", { method: "POST", body: {} });
        })
        .then(function (r) {
          CS.toast("Produto publicado na loja: " + r.produto.nome);
          el.innerHTML = "";
          carregarImportacoes();
        })
        .catch(function (e) {
          btnPublicar.disabled = false;
          btnPublicar.textContent = "Publicar na loja (1 clique)";
          CS.$("#revisao-erro").innerHTML = CS.erroHTML(e.message, false);
        });
    });
    var btnRecusar = CS.$("#btn-recusar-importacao");
    if (btnRecusar) btnRecusar.addEventListener("click", function () {
      btnRecusar.disabled = true;
      adminApi("/api/admin/loja/importacoes/" + encodeURIComponent(i.id) + "/recusar", { method: "POST", body: {} })
        .then(function () {
          CS.toast("Importação recusada.");
          el.innerHTML = "";
          carregarImportacoes();
        })
        .catch(function (e) {
          btnRecusar.disabled = false;
          CS.$("#revisao-erro").innerHTML = CS.erroHTML(e.message, false);
        });
    });
  }

  CS.$("#form-importacao").addEventListener("submit", function (e) {
    e.preventDefault();
    var erroEl = CS.$("#importacao-erro");
    var link = CS.$("#imp-link").value.trim();
    if (!link) { erroEl.innerHTML = CS.erroHTML("Cole o link do produto no AliExpress.", false); return; }
    var btn = CS.$("#btn-criar-importacao");
    btn.disabled = true;
    btn.textContent = "Lendo o link e calculando…";
    adminApi("/api/admin/loja/importacoes", {
      method: "POST",
      body: {
        link: link,
        custo: CS.$("#imp-custo").value === "" ? 0 : Number(CS.$("#imp-custo").value),
        frete: CS.$("#imp-frete").value === "" ? 0 : Number(CS.$("#imp-frete").value),
        margem_pct: CS.$("#imp-margem").value === "" ? null : Number(CS.$("#imp-margem").value),
        titulo_pt: CS.$("#imp-titulo-pt").value.trim(),
        categoria_id: CS.$("#imp-categoria").value || null
      }
    }).then(function (r) {
      btn.disabled = false;
      btn.textContent = "Adicionar à fila de revisão";
      erroEl.innerHTML = "";
      CS.$("#form-importacao").reset();
      CS.toast(r.extracao && r.extracao.extracao === "pagina_publica"
        ? "Link lido! Confira a revisão abaixo."
        : "Adicionado à fila. Preencha a revisão manualmente.");
      carregarImportacoes().then(function () { abrirImportacao(r.importacao.id); });
    }).catch(function (e2) {
      btn.disabled = false;
      btn.textContent = "Adicionar à fila de revisão";
      erroEl.innerHTML = CS.erroHTML(e2.message, false);
    });
  });

  /* ---------------- Cupons e regras ---------------- */
  function carregarCupons() {
    var el = CS.$("#cupons-lista");
    el.innerHTML = CS.carregandoHTML("Carregando cupons…");
    adminApi("/api/admin/loja/cupons").then(function (raw) {
      estado.cupons = CS.asArray(raw && (raw.cupons || raw));
      renderCupons();
    }).catch(function (e) {
      el.innerHTML = CS.erroHTML(e.message, true);
      CS.ligarRetry(el, carregarCupons);
    });
    adminApi("/api/admin/loja/config").then(function (raw) {
      var c = (raw && raw.configuracoes) || {};
      CS.$("#cfg-loja-frete").value = c.loja_frete_fixo ?? "";
      CS.$("#cfg-loja-gratis").value = c.loja_frete_gratis_acima ?? "";
      CS.$("#cfg-loja-pix").value = c.loja_pix_desconto_pct ?? "";
      CS.$("#cfg-loja-imposto").value = c.loja_importacao_imposto_pct ?? "";
      CS.$("#cfg-loja-taxa").value = c.loja_importacao_taxa_pct ?? "";
      CS.$("#cfg-loja-margem").value = c.loja_importacao_margem_pct ?? "";
    }).catch(function () { /* regras são refinamento */ });
  }

  function renderCupons() {
    var el = CS.$("#cupons-lista");
    if (!estado.cupons.length) {
      el.innerHTML = '<div class="vazio">Nenhum cupom ainda. Crie o primeiro abaixo (ex.: BEMVINDA10).</div>';
      return;
    }
    el.innerHTML = '<div class="lista-itens">' + estado.cupons.map(function (c) {
      var desconto = c.tipo === "percentual" ? c.valor + "%" : CS.fmtBRL(c.valor);
      return '<article class="item-linha"><div class="item-linha__corpo"><h3>' + CS.esc(c.codigo) + "</h3>" +
        '<p class="texto-suave">' + desconto + " de desconto" +
        (CS.num(c.minimo) > 0 ? " · compra mínima " + CS.fmtBRL(c.minimo) : "") +
        " · usado " + c.usos + (c.usos_max ? " de " + c.usos_max : "") +
        (c.validade ? " · válido até " + CS.esc(CS.fmtData(c.validade)) : "") + "</p>" +
        (c.ativo ? '<span class="etiqueta etiqueta--ok">Ativo</span>' : '<span class="etiqueta etiqueta--erro">Inativo</span>') +
        ' <span class="etiqueta">' + CS.esc(c.escopo === "curso" ? "Só cursos" : c.escopo === "ambos" ? "Loja e cursos" : "Só loja") + "</span>" +
        '</div><div class="item-linha__acoes">' +
        '<button type="button" class="btn btn--contorno btn--pequeno" data-editar-cupom="' + CS.esc(c.id) + '">Editar</button>' +
        '<button type="button" class="btn btn--perigo btn--pequeno" data-excluir-cupom="' + CS.esc(c.id) + '">Excluir</button>' +
        "</div></article>";
    }).join("") + "</div>";
    CS.$$("[data-editar-cupom]", el).forEach(function (b) {
      b.addEventListener("click", function () {
        var c = estado.cupons.filter(function (x) { return String(x.id) === b.getAttribute("data-editar-cupom"); })[0];
        if (c) editarCupom(c);
      });
    });
    CS.$$("[data-excluir-cupom]", el).forEach(function (b) {
      b.addEventListener("click", function () {
        if (!b.getAttribute("data-confirmando")) {
          b.setAttribute("data-confirmando", "1");
          b.textContent = "Confirmar?";
          setTimeout(function () { if (b.isConnected) { b.removeAttribute("data-confirmando"); b.textContent = "Excluir"; } }, 5000);
          return;
        }
        b.disabled = true;
        adminApi("/api/admin/loja/cupons/" + encodeURIComponent(b.getAttribute("data-excluir-cupom")), { method: "DELETE" })
          .then(function () { CS.toast("Cupom excluído."); carregarCupons(); })
          .catch(function (e) { b.disabled = false; CS.toast(e.message, "erro"); });
      });
    });
  }

  function limparFormCupom() {
    estado.editandoCupom = null;
    CS.$("#titulo-form-cupom").textContent = "Novo cupom";
    CS.$("#btn-salvar-cupom").textContent = "Salvar cupom";
    CS.$("#form-cupom").reset();
    CS.$("#cup-ativo").checked = true;
    CS.$("#cupom-erro").innerHTML = "";
  }
  CS.$("#btn-limpar-cupom").addEventListener("click", limparFormCupom);

  function editarCupom(c) {
    limparFormCupom();
    estado.editandoCupom = c.id;
    CS.$("#titulo-form-cupom").textContent = "Editar cupom";
    CS.$("#btn-salvar-cupom").textContent = "Salvar alterações";
    CS.$("#cup-codigo").value = c.codigo;
    CS.$("#cup-tipo").value = c.tipo;
    CS.$("#cup-valor").value = c.valor;
    CS.$("#cup-minimo").value = c.minimo || "";
    CS.$("#cup-validade").value = c.validade ? String(c.validade).slice(0, 10) : "";
    CS.$("#cup-usos-max").value = c.usos_max || "";
    CS.$("#cup-ativo").checked = c.ativo !== false;
    CS.$("#cup-escopo").value = c.escopo || "loja";
    CS.$("#form-cupom").scrollIntoView({ behavior: "smooth" });
  }

  CS.$("#form-cupom").addEventListener("submit", function (e) {
    e.preventDefault();
    var erroEl = CS.$("#cupom-erro");
    var payload = {
      codigo: CS.$("#cup-codigo").value.trim().toUpperCase(),
      tipo: CS.$("#cup-tipo").value,
      valor: Number(CS.$("#cup-valor").value),
      minimo: CS.$("#cup-minimo").value === "" ? 0 : Number(CS.$("#cup-minimo").value),
      validade: CS.$("#cup-validade").value || null,
      usos_max: CS.$("#cup-usos-max").value === "" ? null : Number(CS.$("#cup-usos-max").value),
      ativo: CS.$("#cup-ativo").checked,
      escopo: CS.$("#cup-escopo").value
    };
    if (!payload.codigo) { erroEl.innerHTML = CS.erroHTML("Informe o código do cupom.", false); return; }
    var btn = CS.$("#btn-salvar-cupom");
    btn.disabled = true;
    var req = estado.editandoCupom
      ? adminApi("/api/admin/loja/cupons/" + encodeURIComponent(estado.editandoCupom), { method: "PUT", body: payload })
      : adminApi("/api/admin/loja/cupons", { method: "POST", body: payload });
    req.then(function () {
      btn.disabled = false;
      CS.toast(estado.editandoCupom ? "Cupom atualizado!" : "Cupom criado!");
      limparFormCupom();
      carregarCupons();
    }).catch(function (e2) {
      btn.disabled = false;
      erroEl.innerHTML = CS.erroHTML(e2.message, false);
    });
  });

  CS.$("#btn-salvar-config-loja").addEventListener("click", function () {
    var btn = this;
    btn.disabled = true;
    adminApi("/api/admin/loja/config", {
      method: "PUT",
      body: {
        loja_frete_fixo: CS.$("#cfg-loja-frete").value,
        loja_frete_gratis_acima: CS.$("#cfg-loja-gratis").value,
        loja_pix_desconto_pct: CS.$("#cfg-loja-pix").value,
        loja_importacao_imposto_pct: CS.$("#cfg-loja-imposto").value,
        loja_importacao_taxa_pct: CS.$("#cfg-loja-taxa").value,
        loja_importacao_margem_pct: CS.$("#cfg-loja-margem").value
      }
    }).then(function () {
      btn.disabled = false;
      CS.$("#loja-config-erro").innerHTML = "";
      CS.toast("Regras da loja salvas!");
    }).catch(function (e) {
      btn.disabled = false;
      CS.$("#loja-config-erro").innerHTML = CS.erroHTML(e.message, false);
    });
  });

  /* ---------------- Entrada ---------------- */
  limparFormProduto();

  window.PainelLoja = {
    carregar: function (aba) {
      if (aba === "loja-pedidos") carregarPedidos();
      if (aba === "loja-produtos") carregarProdutos();
      if (aba === "loja-importar") carregarImportacoes();
      if (aba === "loja-cupons") carregarCupons();
    }
  };
})();
