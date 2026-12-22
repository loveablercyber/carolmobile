/* CarolSol Novo — Home: categorias e serviços em destaque (da API) */
(function () {
  "use strict";
  var CS = window.CS;

  document.getElementById("ano").textContent = new Date().getFullYear();

  CS.carregarConfigPublica().then(CS.atualizarLinksWhats);

  function renderCategorias(catalogo) {
    var el = CS.$("#categorias");
    var cats = catalogo.categorias.filter(function (c) { return c.servicos.length; });
    if (!cats.length) {
      el.innerHTML = '<div class="vazio">Os serviços estão sendo cadastrados. Chame a Carol no WhatsApp para agendar.</div>';
      return;
    }
    el.innerHTML = '<div class="categorias">' + cats.map(function (c) {
      var qtd = c.servicos.length;
      return '<a class="categoria-card" href="/agendar?categoria=' + encodeURIComponent(c.id) + '">' +
        (c.foto_url ? '<span class="categoria-card__foto"><img src="' + CS.esc(c.foto_url) + '" alt="' + CS.esc(c.nome) + '" loading="lazy"></span>' : "") +
        "<strong>" + CS.esc(c.nome) + "</strong>" +
        "<span>" + (c.descricao ? CS.esc(c.descricao) : qtd + (qtd === 1 ? " serviço" : " serviços")) + "</span>" +
        '<span class="etiqueta">Ver serviços</span></a>';
    }).join("") + "</div>";
  }

  function cardServico(s) {
    var foto = s.foto_url
      ? '<div class="card__foto"><img src="' + CS.esc(s.foto_url) + '" alt="' + CS.esc(s.nome) + '" loading="lazy"></div>'
      : '<div class="card__foto" aria-hidden="true"></div>';
    var preco = s.preco_a_partir_de != null
      ? '<p class="card__preco"><small>a partir de</small> ' + CS.fmtBRL(s.preco_a_partir_de) + "</p>"
      : "";
    var avaliacao = s.precisa_avaliacao ? '<span class="etiqueta etiqueta--aviso">Precisa de avaliação</span>' : "";
    return '<article class="card">' + foto +
      "<h3>" + CS.esc(s.nome) + "</h3>" +
      (s.descricao ? '<p class="texto-suave">' + CS.esc(s.descricao) + "</p>" : "") +
      preco +
      '<div class="card__meta"><span>⏱ ' + CS.fmtDur(s.duracao_min) + "</span>" + avaliacao + "</div>" +
      '<a class="btn btn--bloco" href="/agendar?servico=' + encodeURIComponent(s.id) + '">Agendar</a></article>';
  }

  function renderDestaques(catalogo) {
    var el = CS.$("#destaques");
    var todos = [];
    catalogo.categorias.forEach(function (c) {
      c.servicos.forEach(function (s) { todos.push(s); });
    });
    if (!todos.length) {
      el.innerHTML = '<div class="vazio">Nenhum serviço publicado ainda. Volte em breve ou chame a Carol no WhatsApp.</div>';
      return;
    }
    var destaques = todos.slice(0, 6);
    el.innerHTML = '<div class="grade-cards">' + destaques.map(cardServico).join("") + "</div>";
  }

  function carregar() {
    CS.carregarCatalogo().then(function (catalogo) {
      renderCategorias(catalogo);
      renderDestaques(catalogo);
    }).catch(function (e) {
      CS.$("#categorias").innerHTML = CS.erroHTML(e.message, true);
      CS.ligarRetry(CS.$("#categorias"), carregar);
      CS.$("#destaques").innerHTML = '<div class="vazio">Não foi possível carregar os serviços agora.</div>';
    });
  }

  carregar();
})();
