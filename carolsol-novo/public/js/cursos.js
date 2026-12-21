/* Invisible Academy — vitrine de cursos (preço/carga/aulas visíveis). */
(function () {
  "use strict";
  var CS = window.CS;
  document.getElementById("ano").textContent = new Date().getFullYear();
  CS.carregarConfigPublica().then(CS.atualizarLinksWhats);

  function cardCurso(c) {
    var preco = c.promocional
      ? CS.fmtBRL(c.preco) + ' <small>' + CS.fmtBRL(c.preco_cheio) + "</small>"
      : CS.fmtBRL(c.preco);
    var minha = c.minha_matricula
      ? '<p><span class="etiqueta etiqueta--ok">Você já está matriculada · ' + CS.esc(c.minha_matricula.status_rotulo) + "</span></p>"
      : "";
    var kit = c.kit
      ? '<p class="texto-suave">Kit de materiais opcional: <strong>' + CS.fmtBRL(c.kit.preco) + "</strong></p>"
      : "";
    var cta = c.minha_matricula && (c.minha_matricula.status === "ativa" || c.minha_matricula.status === "concluida")
      ? '<a class="btn" href="/minha-area">Continuar estudando</a>'
      : '<a class="btn" href="/cursos/' + CS.esc(c.slug) + '">Ver curso e me matricular</a>';
    return '<article class="curso-card">' +
      '<a class="curso-card__foto" href="/cursos/' + CS.esc(c.slug) + '">' +
      (c.foto_url ? '<img src="' + CS.esc(c.foto_url) + '" alt="' + CS.esc(c.titulo) + '" loading="lazy">' : "") + "</a>" +
      '<div class="curso-card__corpo">' +
      '<h3 class="curso-card__titulo">' + CS.esc(c.titulo) + "</h3>" +
      (c.subtitulo ? '<p class="texto-suave">' + CS.esc(c.subtitulo) + "</p>" : "") +
      '<div class="curso-card__meta">' +
      '<span class="etiqueta etiqueta--cobre">' + CS.esc(c.nivel) + "</span>" +
      '<span class="etiqueta">' + CS.esc(String(c.carga_horas).replace(".", ",")) + "h de carga</span>" +
      '<span class="etiqueta">' + c.total_aulas + " aulas</span>" +
      '<span class="etiqueta etiqueta--ok">Certificado</span></div>' +
      '<p class="curso-card__preco">' + preco + "</p>" + kit + minha +
      '<div class="curso-card__acoes">' + cta + "</div>" +
      "</div></article>";
  }

  function carregar() {
    var el = CS.$("#cursos-lista");
    el.innerHTML = CS.carregandoHTML("Carregando cursos…");
    CS.api("/api/cursos").then(function (raw) {
      var cursos = CS.asArray(raw && (raw.cursos || raw));
      if (!cursos.length) {
        el.innerHTML = '<div class="vazio">Nenhum curso publicado no momento. Fale com a Carol no WhatsApp.</div>';
        return;
      }
      el.innerHTML = '<div class="grade-cursos">' + cursos.map(cardCurso).join("") + "</div>";
    }).catch(function (e) {
      el.innerHTML = CS.erroHTML(e.message, true);
      CS.ligarRetry(el, carregar);
    });
  }
  carregar();
})();
