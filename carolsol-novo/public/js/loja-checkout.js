/* Sol Hair Closet — checkout: identificação, endereço, cupom e Pix simulado. */
(function () {
  "use strict";
  var CS = window.CS;
  document.getElementById("ano").textContent = new Date().getFullYear();
  CS.carregarConfigPublica().then(CS.atualizarLinksWhats);

  var estado = {
    validacao: null, enderecos: [], enderecoSelecionado: null,
    usandoEnderecoSalvo: false, pedido: null
  };

  function erro(msg) {
    CS.$("#checkout-erro").innerHTML = msg ? CS.erroHTML(msg, false) : "";
    if (msg) window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function mascaraCep(v) {
    var d = String(v || "").replace(/\D/g, "").slice(0, 8);
    return d.length > 5 ? d.slice(0, 5) + "-" + d.slice(5) : d;
  }

  function enderecoTexto(e) {
    return e.rua + ", " + e.numero + (e.complemento ? " — " + e.complemento : "") +
      " · " + e.bairro + " · " + e.cidade + "/" + e.estado + " · CEP " + (e.cep_formatado || e.cep);
  }

  function renderizarCheckout() {
    var v = estado.validacao;
    var el = CS.$("#checkout-conteudo");
    var enderecosSalvos = estado.enderecos.length
      ? '<p class="grupo-rotulo">Endereços salvos</p>' + estado.enderecos.map(function (e) {
          var sel = estado.usandoEnderecoSalvo && String(estado.enderecoSelecionado) === String(e.id);
          return '<button type="button" class="endereco-card' + (sel ? " selecionado" : "") + '" data-endereco-salvo="' + CS.esc(e.id) + '">' +
            "<strong>" + CS.esc(e.rotulo || e.destinatario) + "</strong>" + (e.padrao ? ' <span class="etiqueta etiqueta--ok">Padrão</span>' : "") +
            "<br>" + CS.esc(enderecoTexto(e)) + "</button>";
        }).join("") +
        '<button type="button" class="btn btn--contorno btn--pequeno" id="btn-novo-endereco">Usar um novo endereço</button>'
      : "";

    el.innerHTML = '<div class="checkout-grade">' +
      "<div>" +
      '<section class="painel-passo"><h2>1 · Quem está comprando</h2>' +
      '<p class="passo-sub">Seu perfil é criado automaticamente — sem senha.</p>' +
      '<div class="campo"><label for="ck-nome">Seu nome</label><input type="text" id="ck-nome" autocomplete="name" placeholder="Nome completo"></div>' +
      '<div class="campo"><label for="ck-telefone">WhatsApp (com DDD)</label><input type="tel" id="ck-telefone" autocomplete="tel" inputmode="tel" placeholder="(14) 99999-9999">' +
      '<p class="ajuda">É por ele que você acompanha o pedido em Minha área.</p></div>' +
      "</section>" +

      '<section class="painel-passo"><h2>2 · Endereço de entrega</h2>' + enderecosSalvos +
      '<div id="bloco-novo-endereco">' +
      '<div class="linha-campos linha-campos--2">' +
      '<div class="campo"><label for="ck-destinatario">Quem recebe</label><input type="text" id="ck-destinatario" autocomplete="name"></div>' +
      '<div class="campo"><label for="ck-cep">CEP</label><input type="text" id="ck-cep" inputmode="numeric" autocomplete="postal-code" placeholder="17000-000"></div></div>' +
      '<div class="linha-campos linha-campos--2">' +
      '<div class="campo"><label for="ck-rua">Rua / avenida</label><input type="text" id="ck-rua" autocomplete="street-address"></div>' +
      '<div class="campo"><label for="ck-numero">Número</label><input type="text" id="ck-numero" inputmode="numeric"></div></div>' +
      '<div class="campo"><label for="ck-complemento">Complemento (opcional)</label><input type="text" id="ck-complemento" placeholder="Apto, bloco, referência…"></div>' +
      '<div class="linha-campos linha-campos--3">' +
      '<div class="campo"><label for="ck-bairro">Bairro</label><input type="text" id="ck-bairro"></div>' +
      '<div class="campo"><label for="ck-cidade">Cidade</label><input type="text" id="ck-cidade" autocomplete="address-level2"></div>' +
      '<div class="campo"><label for="ck-estado">UF</label><input type="text" id="ck-estado" maxlength="2" placeholder="SP"></div></div>' +
      '<label class="interruptor"><input type="checkbox" id="ck-salvar-endereco" checked> Salvar este endereço para a próxima compra</label>' +
      "</div>" +
      '<div class="campo mt-2"><label for="ck-obs">Observações do pedido (opcional)</label><textarea id="ck-obs" placeholder="Ex.: entregar na portaria, horário preferido…"></textarea></div>' +
      "</section>" +
      "</div>" +

      '<aside class="painel-passo checkout-resumo"><h2>Resumo do pedido</h2>' +
      '<div id="ck-itens">' + v.itens.map(function (l) {
        return '<div class="totais__linha"><span>' + CS.esc(l.nome) + (l.variante_nome ? " · " + CS.esc(l.variante_nome) : "") + " × " + l.quantidade +
          (l.importado ? " (importado)" : "") + "</span><span>" + CS.fmtBRL(l.subtotal) + "</span></div>";
      }).join("") + "</div>" +
      '<div class="cupom-linha"><input type="text" id="ck-cupom" placeholder="Cupom de desconto" value="' + CS.esc(window.Sacola.cupomAtual()) + '" aria-label="Cupom de desconto">' +
      '<button type="button" class="btn btn--contorno" id="ck-aplicar-cupom">Aplicar</button></div>' +
      '<div id="ck-cupom-erro"></div>' +
      '<div id="ck-totais">' + window.Sacola.htmlTotais(v) + "</div>" +
      (!v.frete_gratis ? '<p class="texto-suave">Frete grátis em compras a partir de ' + CS.fmtBRL(v.frete_gratis_acima) + ".</p>" : "") +
      (v.tem_importado ? '<p class="alerta alerta--aviso">Seu pedido tem item importado: prazo de até ' + v.prazo_max_dias + " dias, com frete incluso no preço.</p>" : "") +
      '<p class="aviso-teste">Pagamento de teste: o Pix desta etapa é simulado e nenhum dinheiro real é movimentado.</p>' +
      '<button type="button" class="btn btn--grande" id="btn-finalizar">Confirmar pedido e gerar Pix</button>' +
      '<button type="button" class="btn btn--contorno btn--bloco mt-1" data-abrir-sacola>Revisar sacola</button>' +
      "</aside></div>";

    CS.$("#ck-telefone").addEventListener("input", function () { this.value = CS.mascaraTelefone(this.value); });
    CS.$("#ck-cep").addEventListener("input", function () { this.value = mascaraCep(this.value); });
    CS.$("#ck-estado").addEventListener("input", function () { this.value = this.value.toUpperCase(); });

    CS.$$("[data-endereco-salvo]", el).forEach(function (b) {
      b.addEventListener("click", function () {
        estado.usandoEnderecoSalvo = true;
        estado.enderecoSelecionado = b.getAttribute("data-endereco-salvo");
        var e = estado.enderecos.filter(function (x) { return String(x.id) === String(estado.enderecoSelecionado); })[0];
        if (e) preencherEndereco(e);
        CS.$("#bloco-novo-endereco").classList.add("oculto");
        CS.$$("[data-endereco-salvo]", el).forEach(function (x) { x.classList.toggle("selecionado", x === b); });
      });
    });
    var btnNovo = CS.$("#btn-novo-endereco");
    if (btnNovo) btnNovo.addEventListener("click", function () {
      estado.usandoEnderecoSalvo = false;
      estado.enderecoSelecionado = null;
      CS.$("#bloco-novo-endereco").classList.remove("oculto");
      CS.$$("[data-endereco-salvo]", el).forEach(function (x) { x.classList.remove("selecionado"); });
    });

    CS.$("#ck-aplicar-cupom").addEventListener("click", function () {
      var codigo = CS.$("#ck-cupom").value.trim().toUpperCase();
      window.Sacola.gravarCupom(codigo);
      revalidar();
    });

    CS.$("#btn-finalizar").addEventListener("click", finalizar);
    window.Sacola.ligarBotoesSacola();

    // Pré-preenche com a sessão da cliente, quando existir.
    CS.api("/api/cliente/me").then(function (me) {
      if (me && me.cliente) {
        if (!CS.$("#ck-nome").value) CS.$("#ck-nome").value = me.cliente.nome || "";
        if (!CS.$("#ck-telefone").value) CS.$("#ck-telefone").value = CS.fmtTelefone(me.cliente.telefone);
        if (!CS.$("#ck-destinatario").value) CS.$("#ck-destinatario").value = me.cliente.nome || "";
      }
    }).catch(function () { /* visitante: preenche manualmente */ });
  }

  function preencherEndereco(e) {
    CS.$("#ck-destinatario").value = e.destinatario || "";
    CS.$("#ck-cep").value = mascaraCep(e.cep);
    CS.$("#ck-rua").value = e.rua || "";
    CS.$("#ck-numero").value = e.numero || "";
    CS.$("#ck-complemento").value = e.complemento || "";
    CS.$("#ck-bairro").value = e.bairro || "";
    CS.$("#ck-cidade").value = e.cidade || "";
    CS.$("#ck-estado").value = e.estado || "";
  }

  function lerEndereco() {
    return {
      destinatario: CS.$("#ck-destinatario").value.trim(),
      cep: CS.$("#ck-cep").value,
      rua: CS.$("#ck-rua").value.trim(),
      numero: CS.$("#ck-numero").value.trim(),
      complemento: CS.$("#ck-complemento").value.trim(),
      bairro: CS.$("#ck-bairro").value.trim(),
      cidade: CS.$("#ck-cidade").value.trim(),
      estado: CS.$("#ck-estado").value.trim()
    };
  }

  function revalidar() {
    window.Sacola.validar().then(function (v) {
      estado.validacao = v;
      CS.$("#ck-cupom-erro").innerHTML = "";
      CS.$("#ck-totais").innerHTML = window.Sacola.htmlTotais(v);
      CS.$("#ck-itens").innerHTML = v.itens.map(function (l) {
        return '<div class="totais__linha"><span>' + CS.esc(l.nome) + (l.variante_nome ? " · " + CS.esc(l.variante_nome) : "") + " × " + l.quantidade + "</span><span>" + CS.fmtBRL(l.subtotal) + "</span></div>";
      }).join("");
      if (v.cupom) CS.toast("Cupom aplicado: " + v.cupom.codigo);
    }).catch(function (e) {
      CS.$("#ck-cupom-erro").innerHTML = CS.erroHTML(e.message, false);
    });
  }

  function finalizar() {
    erro("");
    var nome = CS.$("#ck-nome").value.trim();
    var telefone = CS.telDigitos(CS.$("#ck-telefone").value);
    if (nome.length < 2) { erro("Informe seu nome para o pedido."); CS.$("#ck-nome").focus(); return; }
    if (telefone.length !== 12 && telefone.length !== 13) { erro("Informe um WhatsApp válido com DDD."); CS.$("#ck-telefone").focus(); return; }
    var endereco = lerEndereco();
    if (endereco.cep.replace(/\D/g, "").length !== 8) { erro("Informe um CEP válido com 8 dígitos."); CS.$("#ck-cep").focus(); return; }
    if (!endereco.rua || !endereco.numero || !endereco.bairro || !endereco.cidade || endereco.estado.length !== 2) {
      erro("Complete o endereço de entrega (rua, número, bairro, cidade e UF).");
      return;
    }
    var btn = CS.$("#btn-finalizar");
    btn.disabled = true;
    btn.textContent = "Criando seu pedido…";
    CS.api("/api/loja/checkout", {
      method: "POST",
      body: {
        nome: nome, telefone: telefone,
        itens: window.Sacola.ler().map(function (i) {
          return { produto_id: i.produto_id, variante_id: i.variante_id, quantidade: i.quantidade };
        }),
        cupom_codigo: CS.$("#ck-cupom").value.trim().toUpperCase() || null,
        endereco: endereco,
        salvar_endereco: CS.$("#ck-salvar-endereco").checked,
        observacoes: CS.$("#ck-obs").value.trim()
      }
    }).then(function (resp) {
      estado.pedido = resp.pedido;
      window.Sacola.limpar();
      renderizarPagamento(resp);
    }).catch(function (e) {
      btn.disabled = false;
      btn.textContent = "Confirmar pedido e gerar Pix";
      erro(e.message);
    });
  }

  function renderizarPagamento(resp) {
    var p = resp.pedido;
    estado.pedido = p;
    CS.$("#checkout-conteudo").innerHTML =
      '<section class="painel-passo" style="max-width:720px;margin:24px auto">' +
      '<h2 class="texto-centro">Pedido ' + CS.esc(p.numero) + " criado!</h2>" +
      '<p class="passo-sub texto-centro">Agora é só pagar o Pix para a Carol separar seu pedido.</p>' +
      '<p class="aviso-teste">Pagamento de teste: este Pix é simulado. Nenhum dinheiro real é movimentado nesta etapa.</p>' +
      '<div class="pix-caixa"><h3>Pix de ' + CS.fmtBRL(p.total) + "</h3>" +
      "<p>Copia e cola (simulado):</p><code data-pix-copia>" + CS.esc(p.pix_copia_cola || "") + "</code>" +
      '<button type="button" class="btn btn--contorno btn--bloco" id="btn-copiar-pix">Copiar código Pix</button></div>' +
      '<div class="resumo"><h3>Resumo</h3>' +
      '<div class="totais__linha"><span>Produtos</span><span>' + CS.fmtBRL(p.subtotal) + "</span></div>" +
      (p.desconto_cupom > 0 ? '<div class="totais__linha"><span>Cupom</span><span>−' + CS.fmtBRL(p.desconto_cupom) + "</span></div>" : "") +
      (p.desconto_pix > 0 ? '<div class="totais__linha"><span>Pix −5%</span><span>−' + CS.fmtBRL(p.desconto_pix) + "</span></div>" : "") +
      '<div class="totais__linha"><span>Frete</span><span>' + (p.frete > 0 ? CS.fmtBRL(p.frete) : "Grátis") + "</span></div>" +
      '<div class="totais__linha totais__total"><span>Total</span><span data-pedido-total>' + CS.fmtBRL(p.total) + "</span></div>" +
      "<p class='mt-2'>Entrega para: " + CS.esc(enderecoTexto(p.endereco || {})) + "</p>" +
      (resp.tem_importado ? "<p>Seu pedido tem item importado: prazo de até " + resp.prazo_max_dias + " dias.</p>" : "") +
      "</div>" +
      '<div id="pagamento-resultado"></div>' +
      '<button type="button" class="btn btn--grande" id="btn-simular-pagamento">Simular pagamento (teste)</button>' +
      '<p class="texto-centro mt-2"><a href="/minha-area">Acompanhar em Meus pedidos</a> · <a href="/loja">Continuar comprando</a></p>' +
      "</section>";

    CS.$("#btn-copiar-pix").addEventListener("click", function () {
      var texto = CS.$("[data-pix-copia]").textContent;
      if (navigator.clipboard) {
        navigator.clipboard.writeText(texto).then(function () { CS.toast("Código Pix copiado!"); });
      } else CS.toast("Selecione o código e copie manualmente.");
    });

    CS.$("#btn-simular-pagamento").addEventListener("click", function () {
      var btn = this;
      btn.disabled = true;
      btn.textContent = "Confirmando…";
      CS.api("/api/loja/pedidos/" + encodeURIComponent(p.id) + "/confirmar-teste", { method: "POST", body: {} })
        .then(function (r) {
          estado.pedido = r.pedido;
          CS.$("#pagamento-resultado").innerHTML =
            '<div class="sucesso-icone" aria-hidden="true">✓</div>' +
            '<p class="alerta alerta--ok"><strong>Pagamento confirmado!</strong> Pedido ' + CS.esc(r.pedido.numero) +
            " pago no valor de " + CS.fmtBRL(r.pedido.total) + ". A Carol já foi avisada e vai preparar seu pedido. Acompanhe o status e o rastreio em Minha área.</p>";
          btn.remove();
          CS.toast("Pedido pago com sucesso!");
        })
        .catch(function (e) {
          btn.disabled = false;
          btn.textContent = "Simular pagamento (teste)";
          CS.$("#pagamento-resultado").innerHTML = CS.erroHTML(e.message, false);
        });
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function carregar() {
    if (!window.Sacola.ler().length) {
      CS.$("#checkout-conteudo").innerHTML = '<div class="vazio">Sua sacola está vazia. <a href="/loja">Ver produtos da loja</a></div>';
      return;
    }
    CS.api("/api/loja/enderecos").then(function (raw) {
      estado.enderecos = CS.asArray(raw && (raw.enderecos || raw));
    }).catch(function () { estado.enderecos = []; })
      .then(function () { return window.Sacola.validar(); })
      .then(function (v) {
        estado.validacao = v;
        renderizarCheckout();
      })
      .catch(function (e) {
        CS.$("#checkout-conteudo").innerHTML = "";
        erro(e.message);
        CS.$("#checkout-erro").innerHTML += '<p><button type="button" class="btn btn--contorno" data-retry>Tentar de novo</button> <a class="btn" href="/loja">Voltar para a loja</a></p>';
        CS.ligarRetry(CS.$("#checkout-erro"), carregar);
      });
  }

  document.addEventListener("cs-sacola-mudou", function () {
    if (!estado.pedido && estado.validacao && !window.Sacola.estaAberta()) revalidar();
  });

  carregar();
})();
