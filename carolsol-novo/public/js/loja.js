/* Sol Hair Closet — vitrine: categorias, busca e cards grandes. */
(function () {
  "use strict";
  var CS = window.CS;
  document.getElementById("ano").textContent = new Date().getFullYear();
  CS.carregarConfigPublica().then(CS.atualizarLinksWhats);

  var estado = { categoria: "", busca: "", produtos: [], favoritos: {} };

  function prazoTexto(p) {
    if (p.importado) return "Importado · entrega em " + p.prazo_entrega.min_dias + " a " + p.prazo_entrega.max_dias + " dias";
    return "Entrega em " + p.prazo_entrega.min_dias + " a " + p.prazo_entrega.max_dias + " dias úteis";
  }

  function cardProduto(p) {
    var selo = p.importado
      ? '<span class="produto-card__selo produto-card__selo--importado">Importado · ' + p.prazo_entrega.min_dias + "–" + p.prazo_entrega.max_dias + " dias</span>"
      : (p.destaque ? '<span class="produto-card__selo">Destaque</span>' : "");
    var precoCheio = p.preco_promocional != null && p.preco_promocional < p.preco_a_partir_de
      ? '<p class="produto-card__prazo"><s>' + CS.fmtBRL(p.preco) + "</s></p>" : "";
    var atacado = p.atacado
      ? '<p><span class="etiqueta etiqueta--ok">Atacado: ' + CS.fmtBRL(p.atacado.preco) + " a partir de " + p.atacado.qtd_minima + " un.</span></p>" : "";
    return '<article class="produto-card">' +
      '<a class="produto-card__foto" href="/loja/produto/' + CS.esc(p.slug) + '" aria-label="Ver ' + CS.esc(p.nome) + '">' +
      (p.foto ? '<img src="' + CS.esc(p.foto) + '" alt="' + CS.esc(p.nome) + '" loading="lazy">' : "") + selo + "</a>" +
      '<div class="produto-card__corpo">' +
      '<p class="produto-card__prazo">' + CS.esc(p.categoria_nome || "") + "</p>" +
      '<h3 class="produto-card__nome">' + CS.esc(p.nome) + "</h3>" + precoCheio +
      '<p class="produto-card__preco">' + CS.fmtBRL(p.preco_a_partir_de) + "</p>" +
      '<p class="produto-card__pix">' + CS.fmtBRL(p.preco_pix) + " no Pix (−" + p.pix_desconto_pct + "%)</p>" +
      '<p class="produto-card__prazo">' + CS.esc(prazoTexto(p)) + "</p>" + atacado +
      '<div class="produto-card__acoes">' +
      '<a class="btn" href="/loja/produto/' + CS.esc(p.slug) + '">Ver produto</a>' +
      '<button type="button" class="btn-favorito' + (estado.favoritos[p.id] ? " ativo" : "") + '" data-favorito="' + CS.esc(p.id) + '" aria-label="Favoritar ' + CS.esc(p.nome) + '" aria-pressed="' + (estado.favoritos[p.id] ? "true" : "false") + '">♥</button>' +
      "</div></div></article>";
  }

  function renderizar() {
    var el = CS.$("#loja-produtos");
    var lista = estado.produtos;
    CS.$("#loja-resumo").textContent = lista.length
      ? lista.length + (lista.length === 1 ? " produto" : " produtos") + " · Pix −5% · frete grátis a partir de R$ 299"
      : "Nenhum produto encontrado.";
    if (!lista.length) {
      el.innerHTML = '<div class="vazio">Nenhum produto encontrado para essa busca. Tente outra palavra ou categoria.</div>';
      return;
    }
    el.innerHTML = '<div class="grade-produtos">' + lista.map(cardProduto).join("") + "</div>";
    CS.$$("[data-favorito]", el).forEach(function (b) {
      b.addEventListener("click", function () { alternarFavorito(b); });
    });
  }

  function alternarFavorito(botao) {
    var id = botao.getAttribute("data-favorito");
    var ativo = botao.classList.contains("ativo");
    botao.disabled = true;
    var req = ativo
      ? CS.api("/api/loja/favoritos/" + encodeURIComponent(id), { method: "DELETE" })
      : CS.api("/api/loja/favoritos", { method: "POST", body: { produto_id: id } });
    req.then(function () {
      botao.disabled = false;
      estado.favoritos[id] = !ativo;
      botao.classList.toggle("ativo", !ativo);
      botao.setAttribute("aria-pressed", !ativo ? "true" : "false");
      CS.toast(!ativo ? "Produto favoritado! Veja em Minha área." : "Produto removido dos favoritos.");
    }).catch(function (e) {
      botao.disabled = false;
      if (e.status === 401) {
        CS.toast("Entre em Minha área com seu WhatsApp para favoritar.", "erro");
        setTimeout(function () { window.location.href = "/minha-area"; }, 900);
      } else CS.toast(e.message, "erro");
    });
  }

  function carregarCategorias() {
    return CS.api("/api/loja/categorias").then(function (raw) {
      var categorias = CS.asArray(raw && (raw.categorias || raw));
      var el = CS.$("#loja-categorias");
      el.innerHTML = '<button type="button" class="loja-categoria-btn ativa" data-cat="">Todos</button>' +
        categorias.map(function (c) {
          return '<button type="button" class="loja-categoria-btn" data-cat="' + CS.esc(c.slug) + '">' + CS.esc(c.nome) + "</button>";
        }).join("");
      CS.$$("[data-cat]", el).forEach(function (b) {
        b.addEventListener("click", function () {
          estado.categoria = b.getAttribute("data-cat");
          CS.$$("[data-cat]", el).forEach(function (x) { x.classList.toggle("ativa", x === b); });
          carregarProdutos();
        });
      });
    }).catch(function () { /* categorias são um refinamento; a vitrine segue */ });
  }

  function carregarFavoritos() {
    return CS.api("/api/loja/favoritos").then(function (raw) {
      CS.asArray(raw && (raw.favoritos || raw)).forEach(function (p) { estado.favoritos[p.id] = true; });
    }).catch(function () { /* visitante sem login: sem favoritos */ });
  }

  function carregarProdutos() {
    var el = CS.$("#loja-produtos");
    el.innerHTML = CS.carregandoHTML("Carregando a vitrine…");
    var params = new URLSearchParams();
    if (estado.busca) params.set("busca", estado.busca);
    if (estado.categoria) params.set("categoria", estado.categoria);
    var url = "/api/loja/produtos" + (params.toString() ? "?" + params.toString() : "");
    CS.api(url).then(function (raw) {
      estado.produtos = CS.asArray(raw && (raw.produtos || raw));
      CS.$("#loja-erro").innerHTML = "";
      renderizar();
    }).catch(function (e) {
      el.innerHTML = "";
      CS.$("#loja-erro").innerHTML = CS.erroHTML(e.message, true);
      CS.ligarRetry(CS.$("#loja-erro"), carregarProdutos);
    });
  }

  var timerBusca = null;
  CS.$("#loja-busca").addEventListener("input", function () {
    estado.busca = this.value.trim();
    clearTimeout(timerBusca);
    timerBusca = setTimeout(carregarProdutos, 350);
  });

  /* Atacado B2B: solicitação → aprovação da Carol → preços liberados */
  var btnAtacado = CS.$("#btn-atacado");
  if (btnAtacado) {
    CS.$("#atacado-telefone").addEventListener("input", function () {
      this.value = CS.mascaraTelefone(this.value);
    });
    btnAtacado.addEventListener("click", function () {
      var nome = CS.$("#atacado-nome").value.trim();
      var telefone = CS.telDigitos(CS.$("#atacado-telefone").value);
      var erroEl = CS.$("#atacado-erro");
      if (nome.length < 2 || (telefone.length !== 12 && telefone.length !== 13)) {
        erroEl.innerHTML = CS.erroHTML("Informe seu nome e WhatsApp com DDD.", false);
        return;
      }
      btnAtacado.disabled = true;
      btnAtacado.textContent = "Enviando…";
      CS.api("/api/loja/atacado/solicitar", {
        method: "POST",
        body: { nome: nome, telefone: telefone, mensagem: CS.$("#atacado-mensagem").value.trim() }
      }).then(function (resp) {
        erroEl.innerHTML = "";
        CS.$("#atacado-sucesso").innerHTML = '<div class="alerta alerta--ok" role="status">' +
          CS.esc(resp.mensagem || "Solicitação enviada!") + "</div>";
        btnAtacado.textContent = resp.ja_aprovado ? "Atacado já liberado" : "Solicitação enviada";
      }).catch(function (e) {
        btnAtacado.disabled = false;
        btnAtacado.textContent = "Solicitar preços de atacado";
        erroEl.innerHTML = CS.erroHTML(e.message, false);
      });
    });
  }

  if (new URLSearchParams(window.location.search).get("sacola") === "1") {
    setTimeout(function () { window.Sacola.abrir(); }, 400);
  }

  carregarCategorias();
  carregarFavoritos().then(carregarProdutos);
})();
