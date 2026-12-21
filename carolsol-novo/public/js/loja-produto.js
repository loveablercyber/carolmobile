/* Sol Hair Closet — página do produto: fotos, variantes, quantidade, sacola. */
(function () {
  "use strict";
  var CS = window.CS;
  document.getElementById("ano").textContent = new Date().getFullYear();
  CS.carregarConfigPublica().then(CS.atualizarLinksWhats);

  function slugDaUrl() {
    var partes = window.location.pathname.split("/").filter(Boolean);
    if (partes[0] === "loja" && partes[1] === "produto" && partes[2]) return decodeURIComponent(partes[2]);
    return CS.query("slug") || "";
  }

  var estado = { produto: null, variante: null, quantidade: 1, foto: 0 };

  function precoAtual() {
    var p = estado.produto;
    if (!p) return 0;
    if (estado.variante) return estado.variante.preco;
    return p.preco_a_partir_de;
  }

  function renderizar() {
    var p = estado.produto;
    var el = CS.$("#produto");
    var fotoAtual = (p.fotos && p.fotos[estado.foto]) || p.foto || "";
    var miniaturas = (p.fotos || []).length > 1
      ? '<div class="produto-miniaturas">' + p.fotos.map(function (f, i) {
          return '<button type="button" class="' + (i === estado.foto ? "ativa" : "") + '" data-foto="' + i + '" aria-label="Foto ' + (i + 1) + '"><img src="' + CS.esc(f) + '" alt=""></button>';
        }).join("") + "</div>"
      : "";
    var variantes = (p.variantes || []).length
      ? '<p class="grupo-rotulo">Escolha a opção</p><div class="variante-opcoes" role="group" aria-label="Opções do produto">' +
        p.variantes.map(function (v) {
          var selecionado = estado.variante && String(estado.variante.id) === String(v.id);
          var estoqueTxt = v.sob_encomenda ? "Sob encomenda" : (v.disponivel ? v.estoque + " em estoque" : "Esgotado");
          return '<button type="button" class="variante-btn' + (selecionado ? " selecionado" : "") + '" data-variante="' + CS.esc(v.id) + '"' +
            (v.disponivel ? "" : " disabled") + ' aria-pressed="' + (selecionado ? "true" : "false") + '">' +
            CS.esc(v.nome) + "<small>" + CS.fmtBRL(v.preco) + " · " + estoqueTxt + "</small></button>";
        }).join("") + "</div>"
      : "";
    var estoqueTxt = p.importado
      ? "Sob encomenda internacional — a Carol confirma e compra para você após o pagamento."
      : (estado.variante
          ? (estado.variante.disponivel ? estado.variante.estoque + " em estoque no salão" : "Opção esgotada")
          : (p.disponivel ? p.estoque + " em estoque no salão" : "Esgotado no momento"));
    var preco = precoAtual();
    var pix = Math.round(preco * (1 - p.pix_desconto_pct / 100) * 100) / 100;
    var atacado = p.atacado
      ? '<p class="alerta alerta--ok">Preço de atacado para profissionais: <strong>' + CS.fmtBRL(p.atacado.preco) + "</strong> a partir de " + p.atacado.qtd_minima + " unidades (aplicado na sacola).</p>"
      : "";
    var podeComprar = estado.variante ? estado.variante.disponivel : p.disponivel;

    el.innerHTML = '<div class="produto-grade">' +
      "<div>" +
      '<div class="produto-foto">' + (fotoAtual ? '<img src="' + CS.esc(fotoAtual) + '" alt="' + CS.esc(p.nome) + '">' : "") + "</div>" +
      miniaturas +
      '<p class="aviso-ilustrativo">Foto ilustrativa nesta fase de teste — a foto real entra com a conferência da Carol.</p>' +
      "</div>" +
      "<div>" +
      '<p class="texto-suave">' + CS.esc(p.categoria_nome || "Sol Hair Closet") + "</p>" +
      "<h1 style='font-size:clamp(1.7rem,5vw,2.4rem)'>" + CS.esc(p.nome) + "</h1>" +
      (p.importado ? '<p><span class="etiqueta etiqueta--aviso">Importado · entrega em ' + p.prazo_entrega.min_dias + " a " + p.prazo_entrega.max_dias + " dias · frete incluso</span></p>"
        : '<p><span class="etiqueta etiqueta--ok">Em estoque no salão · entrega em ' + p.prazo_entrega.min_dias + " a " + p.prazo_entrega.max_dias + " dias úteis</span></p>") +
      '<p class="produto-card__preco" style="font-size:1.7rem" data-produto-preco>' + CS.fmtBRL(preco) + "</p>" +
      '<p class="produto-card__pix" style="font-size:1.15rem" data-produto-pix>' + CS.fmtBRL(pix) + " no Pix (−" + p.pix_desconto_pct + "%)</p>" +
      atacado + variantes +
      '<p class="grupo-rotulo">Quantidade</p>' +
      '<div class="qtd-controle"><button type="button" id="qtd-menos" aria-label="Diminuir quantidade">−</button>' +
      '<input type="number" id="qtd" min="1" max="99" value="' + estado.quantidade + '" aria-label="Quantidade">' +
      '<button type="button" id="qtd-mais" aria-label="Aumentar quantidade">+</button></div>' +
      '<p class="texto-suave" data-estoque>' + CS.esc(estoqueTxt) + "</p>" +
      '<p class="produto-card__preco" data-subtotal>Subtotal: ' + CS.fmtBRL(preco * estado.quantidade) + "</p>" +
      '<div class="produto-card__acoes">' +
      '<button type="button" class="btn btn--grande" id="btn-adicionar" style="flex:1"' + (podeComprar ? "" : " disabled") + ">" +
      (podeComprar ? "Adicionar à sacola" : "Esgotado") + "</button>" +
      '<button type="button" class="btn-favorito' + (p.favorito ? " ativo" : "") + '" id="btn-favorito" aria-label="Favoritar produto" aria-pressed="' + (p.favorito ? "true" : "false") + '">♥</button>' +
      "</div>" +
      '<button type="button" class="btn btn--marrom btn--bloco mt-1" id="btn-comprar-agora"' + (podeComprar ? "" : " disabled") + ">Comprar agora</button>" +
      '<div class="resumo"><h3>Sobre este produto</h3><p style="white-space:pre-wrap;margin:0">' + CS.esc(p.descricao || "") + "</p></div>" +
      '<div class="resumo"><h3>Entrega e pagamento</h3>' +
      "<p>" + (p.importado
        ? "Produto importado sob encomenda: o prazo internacional é de " + p.prazo_entrega.min_dias + " a " + p.prazo_entrega.max_dias + " dias e o frete já está incluso no preço. Você acompanha o pedido e o rastreio em Minha área."
        : "Produto em estoque no salão: entrega em " + p.prazo_entrega.min_dias + " a " + p.prazo_entrega.max_dias + " dias úteis. Frete grátis em compras a partir de R$ 299.") + "</p>" +
      "<p>Pagamento no Pix com " + p.pix_desconto_pct + "% de desconto sobre os produtos. Nesta fase de teste o Pix é simulado — nenhum dinheiro real é movimentado.</p></div>" +
      "</div></div>";

    CS.$$("[data-foto]", el).forEach(function (b) {
      b.addEventListener("click", function () {
        estado.foto = Number(b.getAttribute("data-foto"));
        renderizar();
      });
    });
    CS.$$("[data-variante]", el).forEach(function (b) {
      b.addEventListener("click", function () {
        estado.variante = p.variantes.filter(function (v) { return String(v.id) === b.getAttribute("data-variante"); })[0] || null;
        renderizar();
      });
    });
    CS.$("#qtd-menos").addEventListener("click", function () {
      estado.quantidade = Math.max(1, estado.quantidade - 1);
      renderizar();
    });
    CS.$("#qtd-mais").addEventListener("click", function () {
      estado.quantidade = Math.min(99, estado.quantidade + 1);
      renderizar();
    });
    CS.$("#qtd").addEventListener("change", function () {
      estado.quantidade = Math.max(1, Math.min(99, Number(this.value) || 1));
      renderizar();
    });

    function adicionar() {
      window.Sacola.adicionar({
        produto_id: p.id,
        variante_id: estado.variante ? estado.variante.id : null,
        quantidade: estado.quantidade,
        nome: p.nome,
        variante_nome: estado.variante ? estado.variante.nome : null,
        foto: p.foto, slug: p.slug
      });
    }
    var btnAdicionar = CS.$("#btn-adicionar");
    if (btnAdicionar) btnAdicionar.addEventListener("click", function () {
      adicionar();
      CS.toast("Produto adicionado à sacola!");
      window.Sacola.abrir();
    });
    var btnAgora = CS.$("#btn-comprar-agora");
    if (btnAgora) btnAgora.addEventListener("click", function () {
      adicionar();
      window.location.href = "/loja/checkout";
    });
    CS.$("#btn-favorito").addEventListener("click", function () {
      var botao = this;
      var ativo = botao.classList.contains("ativo");
      botao.disabled = true;
      var req = ativo
        ? CS.api("/api/loja/favoritos/" + encodeURIComponent(p.id), { method: "DELETE" })
        : CS.api("/api/loja/favoritos", { method: "POST", body: { produto_id: p.id } });
      req.then(function () {
        botao.disabled = false;
        p.favorito = !ativo;
        botao.classList.toggle("ativo", !ativo);
        CS.toast(!ativo ? "Produto favoritado!" : "Produto removido dos favoritos.");
      }).catch(function (e) {
        botao.disabled = false;
        if (e.status === 401) {
          CS.toast("Entre em Minha área com seu WhatsApp para favoritar.", "erro");
          setTimeout(function () { window.location.href = "/minha-area"; }, 900);
        } else CS.toast(e.message, "erro");
      });
    });
  }

  function carregar() {
    var slug = slugDaUrl();
    if (!slug) {
      CS.$("#produto").innerHTML = "";
      CS.$("#produto-erro").innerHTML = CS.erroHTML("Produto não informado. Volte para a loja e escolha um produto.", false);
      return;
    }
    CS.api("/api/loja/produtos/" + encodeURIComponent(slug)).then(function (raw) {
      estado.produto = raw.produto || raw;
      document.title = estado.produto.nome + " — Sol Hair Closet · Carol Sol";
      var disponiveis = (estado.produto.variantes || []).filter(function (v) { return v.disponivel; });
      estado.variante = disponiveis[0] || (estado.produto.variantes || [])[0] || null;
      renderizar();
    }).catch(function (e) {
      CS.$("#produto").innerHTML = "";
      CS.$("#produto-erro").innerHTML = CS.erroHTML(e.message, true);
      CS.ligarRetry(CS.$("#produto-erro"), carregar);
    });
  }

  carregar();
})();
