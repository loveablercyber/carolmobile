/* Invisible Academy — Painel da Carol: Cursos, Matrículas, Certificados.
   Expõe window.PainelCursos.carregar(aba), chamado por painel.js. */
(function () {
  "use strict";
  var CS = window.CS;

  var estado = {
    cursos: [], produtosKit: [], editandoCurso: null,
    gradeCursoId: null, grade: null,
    editandoModulo: null, editandoAula: null, moduloAula: null
  };

  var ROTULOS_MATRICULA = {
    aguardando_pagamento: ["Aguardando pagamento", "etiqueta--aviso"],
    ativa: ["Ativa", "etiqueta--cobre"],
    concluida: ["Concluída", "etiqueta--ok"],
    cancelada: ["Cancelada", "etiqueta--erro"]
  };

  function adminApi(caminho, opcoes) {
    return CS.api(caminho, opcoes).catch(function (e) {
      if (e && e.status === 401) { window.location.href = "/entrar"; return new Promise(function () {}); }
      throw e;
    });
  }

  function etiquetaMatricula(status) {
    var m = ROTULOS_MATRICULA[status] || [status || "—", ""];
    return '<span class="etiqueta ' + m[1] + '">' + CS.esc(m[0]) + "</span>";
  }

  function confirmar(btn, texto, fn) {
    if (!btn.getAttribute("data-confirmando")) {
      btn.setAttribute("data-confirmando", "1");
      btn.textContent = texto;
      setTimeout(function () { if (btn.isConnected) btn.removeAttribute("data-confirmando"); }, 5000);
      return;
    }
    fn();
  }

  /* ---------------- Cursos ---------------- */
  function renderCursos() {
    var el = CS.$("#cursos-lista-admin");
    if (!estado.cursos.length) {
      el.innerHTML = '<div class="vazio">Nenhum curso ainda. Crie o primeiro no formulário abaixo.</div>';
      return;
    }
    el.innerHTML = '<div class="lista-itens">' + estado.cursos.map(function (c) {
      var preco = c.preco_promocional != null && Number(c.preco_promocional) < Number(c.preco)
        ? CS.fmtBRL(c.preco_promocional) + ' <small style="text-decoration:line-through">' + CS.fmtBRL(c.preco) + "</small>"
        : CS.fmtBRL(c.preco);
      return '<article class="item-linha"><div class="item-linha__corpo">' +
        "<h3>" + CS.esc(c.titulo) + "</h3>" +
        '<p class="texto-suave">' + CS.esc(c.nivel) + " · " + CS.esc(String(c.carga_horas).replace(".", ",")) + "h · " + c.total_aulas + " aulas · " +
        '<span class="etiqueta ' + (c.status === "ativo" ? "etiqueta--ok" : "etiqueta--aviso") + '">' + CS.esc(c.status) + "</span></p>" +
        '<p><strong>' + preco + "</strong> · " + c.matriculas_ativas + " matrículas pagas · " + c.matriculas_pendentes + " aguardando · receita (teste) " + CS.fmtBRL(c.receita) + "</p></div>" +
        '<div class="item-linha__acoes">' +
        '<button type="button" class="btn btn--contorno btn--pequeno" data-grade-curso="' + CS.esc(c.id) + '">Módulos e aulas</button>' +
        '<button type="button" class="btn btn--contorno btn--pequeno" data-editar-curso="' + CS.esc(c.id) + '">Editar</button>' +
        '<a class="btn btn--contorno btn--pequeno" href="/cursos/' + CS.esc(c.slug) + '" target="_blank" rel="noopener">Ver na vitrine</a>' +
        '<button type="button" class="btn btn--perigo btn--pequeno" data-excluir-curso="' + CS.esc(c.id) + '">Excluir</button>' +
        "</div></article>";
    }).join("") + "</div>";

    CS.$$("[data-editar-curso]", el).forEach(function (b) {
      b.addEventListener("click", function () {
        var c = estado.cursos.filter(function (x) { return String(x.id) === b.getAttribute("data-editar-curso"); })[0];
        preencherFormCurso(c);
      });
    });
    CS.$$("[data-grade-curso]", el).forEach(function (b) {
      b.addEventListener("click", function () { carregarGrade(b.getAttribute("data-grade-curso")); });
    });
    CS.$$("[data-excluir-curso]", el).forEach(function (b) {
      b.addEventListener("click", function () {
        confirmar(this, "Confirmar exclusão?", function () {
          adminApi("/api/admin/cursos/" + encodeURIComponent(b.getAttribute("data-excluir-curso")), { method: "DELETE" })
            .then(function (r) {
              CS.toast(r.aviso || "Curso excluído.");
              CS.$("#curso-grade-admin").innerHTML = "";
              carregarCursos();
            })
            .catch(function (e) { CS.toast(e.message, "erro"); });
        });
      });
    });
  }

  function preencherFormCurso(c) {
    estado.editandoCurso = c.id;
    CS.$("#titulo-form-curso").textContent = "Editar curso";
    CS.$("#ca-titulo").value = c.titulo || "";
    CS.$("#ca-subtitulo").value = c.subtitulo || "";
    CS.$("#ca-descricao").value = c.descricao || "";
    CS.$("#ca-preco").value = c.preco;
    CS.$("#ca-promocional").value = c.preco_promocional == null ? "" : c.preco_promocional;
    CS.$("#ca-carga").value = c.carga_horas;
    CS.$("#ca-nivel").value = c.nivel || "Iniciante";
    CS.$("#ca-status").value = c.status || "rascunho";
    CS.$("#ca-foto").value = c.foto_url || "";
    CS.$("#ca-kit").value = c.kit_produto_id || "";
    CS.$("#ca-kit-preco").value = c.kit_preco == null ? "" : c.kit_preco;
    CS.$("#form-curso-admin").scrollIntoView({ behavior: "smooth" });
  }

  function limparFormCurso() {
    estado.editandoCurso = null;
    CS.$("#titulo-form-curso").textContent = "Novo curso";
    ["ca-titulo", "ca-subtitulo", "ca-descricao", "ca-preco", "ca-promocional", "ca-carga", "ca-foto", "ca-kit-preco"].forEach(function (id) {
      CS.$("#" + id).value = "";
    });
    CS.$("#ca-nivel").value = "Iniciante";
    CS.$("#ca-status").value = "ativo";
    CS.$("#ca-kit").value = "";
    CS.$("#curso-admin-erro").innerHTML = "";
  }

  function carregarCursos() {
    var el = CS.$("#cursos-lista-admin");
    el.innerHTML = CS.carregandoHTML("Carregando cursos…");
    adminApi("/api/admin/cursos").then(function (raw) {
      estado.cursos = CS.asArray(raw && (raw.cursos || raw));
      estado.produtosKit = CS.asArray(raw && raw.produtos_kit);
      var sel = CS.$("#ca-kit");
      var atual = sel.value;
      sel.innerHTML = '<option value="">Sem kit</option>' + estado.produtosKit.map(function (p) {
        return '<option value="' + CS.esc(p.id) + '">' + CS.esc(p.nome) + " — " + CS.fmtBRL(p.preco_promocional != null ? p.preco_promocional : p.preco) + "</option>";
      }).join("");
      sel.value = atual;
      var pagas = estado.cursos.reduce(function (a, c) { return a + CS.num(c.matriculas_ativas); }, 0);
      var receita = estado.cursos.reduce(function (a, c) { return a + CS.num(c.receita); }, 0);
      CS.$("#cursos-resumo-admin").innerHTML = '<div class="resumo-numeros">' +
        '<div class="numero-card"><strong>' + estado.cursos.filter(function (c) { return c.status === "ativo"; }).length + "</strong><span>cursos na vitrine</span></div>" +
        '<div class="numero-card"><strong>' + pagas + "</strong><span>matrículas pagas</span></div>" +
        '<div class="numero-card"><strong>' + CS.fmtBRL(receita) + "</strong><span>receita (ambiente de teste)</span></div></div>";
      renderCursos();
    }).catch(function (e) {
      el.innerHTML = CS.erroHTML(e.message, true);
      CS.ligarRetry(el, carregarCursos);
    });
  }

  CS.$("#form-curso-admin").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var corpo = {
      titulo: CS.$("#ca-titulo").value.trim(),
      subtitulo: CS.$("#ca-subtitulo").value.trim(),
      descricao: CS.$("#ca-descricao").value.trim(),
      preco: Number(CS.$("#ca-preco").value),
      preco_promocional: CS.$("#ca-promocional").value === "" ? null : Number(CS.$("#ca-promocional").value),
      carga_horas: Number(CS.$("#ca-carga").value),
      nivel: CS.$("#ca-nivel").value,
      status: CS.$("#ca-status").value,
      foto_url: CS.$("#ca-foto").value.trim() || null,
      kit_produto_id: CS.$("#ca-kit").value || null,
      kit_preco: CS.$("#ca-kit-preco").value === "" ? null : Number(CS.$("#ca-kit-preco").value)
    };
    var btn = CS.$("#btn-salvar-curso-admin");
    btn.disabled = true;
    var req = estado.editandoCurso
      ? adminApi("/api/admin/cursos/" + encodeURIComponent(estado.editandoCurso), { method: "PUT", body: corpo })
      : adminApi("/api/admin/cursos", { method: "POST", body: corpo });
    req.then(function () {
      btn.disabled = false;
      CS.toast(estado.editandoCurso ? "Curso atualizado!" : "Curso criado! Agora monte os módulos e aulas.");
      limparFormCurso();
      carregarCursos();
    }).catch(function (e) {
      btn.disabled = false;
      CS.$("#curso-admin-erro").innerHTML = CS.erroHTML(e.message, false);
    });
  });
  CS.$("#btn-limpar-curso-admin").addEventListener("click", limparFormCurso);

  /* ---------------- Grade (módulos e aulas) ---------------- */
  function formModulo(m) {
    m = m || {};
    return '<div class="painel-passo"><h3>' + (estado.editandoModulo ? "Editar módulo" : "Novo módulo") + "</h3>" +
      '<div id="modulo-erro"></div>' +
      '<div class="campo"><label for="mod-titulo">Título do módulo</label>' +
      '<input type="text" id="mod-titulo" value="' + CS.esc(m.titulo || "") + '" placeholder="Ex.: Módulo 1 — Fundamentos"></div>' +
      '<div class="modal__acoes"><button type="button" class="btn" id="btn-salvar-modulo">Salvar módulo</button>' +
      '<button type="button" class="btn btn--contorno" id="btn-cancelar-modulo">Cancelar</button></div></div>';
  }

  function formAula(a) {
    a = a || {};
    return '<div class="painel-passo"><h3>' + (estado.editandoAula ? "Editar aula" : "Nova aula") + "</h3>" +
      '<div id="aula-erro-admin"></div>' +
      '<div class="campo"><label for="au-titulo">Título da aula</label>' +
      '<input type="text" id="au-titulo" value="' + CS.esc(a.titulo || "") + '" placeholder="Ex.: Fita adesiva: aplicação completa"></div>' +
      '<div class="campo"><label for="au-descricao">Descrição curta (opcional)</label>' +
      '<input type="text" id="au-descricao" value="' + CS.esc(a.descricao || "") + '"></div>' +
      '<div class="linha-campos linha-campos--2">' +
      '<div class="campo"><label for="au-tipo">Tipo</label><select id="au-tipo">' +
      '<option value="video"' + (a.tipo === "video" ? " selected" : "") + ">Vídeo + texto</option>" +
      '<option value="texto"' + (a.tipo !== "video" ? " selected" : "") + ">Somente texto</option></select></div>" +
      '<div class="campo"><label for="au-duracao">Duração (minutos)</label>' +
      '<input type="number" id="au-duracao" min="0" step="1" inputmode="numeric" value="' + CS.esc(a.duracao_min || 0) + '"></div></div>' +
      '<div class="campo"><label for="au-video">Link do vídeo (YouTube, Vimeo ou arquivo .mp4)</label>' +
      '<input type="url" id="au-video" value="' + CS.esc(a.video_url || "") + '" placeholder="https://www.youtube.com/watch?v=…">' +
      '<p class="ajuda">Vazio = a aluna vê “vídeo em preparação” e estuda pelo texto. Cole o link real quando gravar.</p></div>' +
      '<div class="campo"><label for="au-texto">Conteúdo em texto da aula</label>' +
      '<textarea id="au-texto" style="min-height:180px" placeholder="Objetivo, passo a passo, cuidados e treino…">' + CS.esc(a.conteudo_texto || "") + "</textarea></div>" +
      '<p><label class="interruptor"><input type="checkbox" id="au-preview"' + (a.gratuita_preview ? " checked" : "") + "> Aula de demonstração gratuita (aberta sem matrícula)</label></p>" +
      '<div class="modal__acoes"><button type="button" class="btn" id="btn-salvar-aula">Salvar aula</button>' +
      '<button type="button" class="btn btn--contorno" id="btn-cancelar-aula">Cancelar</button></div></div>';
  }

  function renderGrade() {
    var el = CS.$("#curso-grade-admin");
    var g = estado.grade;
    if (!g) { el.innerHTML = ""; return; }
    var html = '<h3 class="mt-3">Módulos e aulas — ' + CS.esc(g.curso.titulo) + "</h3>" +
      '<div id="grade-form"></div>' +
      '<p><button type="button" class="btn" id="btn-novo-modulo">+ Novo módulo</button></p>';
    if (!g.modulos.length) {
      html += '<div class="vazio">Nenhum módulo ainda. Crie o primeiro módulo e depois as aulas dele.</div>';
    }
    html += g.modulos.map(function (m, mi) {
      var aulas = m.aulas.map(function (a, ai) {
        return '<div class="grade-aula"><div class="grade-aula__titulo">' + CS.esc(a.titulo) +
          (a.gratuita_preview ? ' <span class="etiqueta etiqueta--ok">Demonstração</span>' : "") +
          (a.tipo === "video" && !a.video_url ? ' <span class="etiqueta etiqueta--aviso">Vídeo pendente</span>' : "") +
          '<div class="grade-aula__meta">' + (a.tipo === "video" ? "Vídeo" : "Texto") + " · " + CS.fmtDur(a.duracao_min) + "</div></div>" +
          '<div class="item-linha__acoes">' +
          '<button type="button" class="btn btn--contorno btn--pequeno" data-aula-sobe="' + CS.esc(a.id) + '" data-modulo="' + CS.esc(m.id) + '"' + (ai === 0 ? " disabled" : "") + ">↑</button>" +
          '<button type="button" class="btn btn--contorno btn--pequeno" data-aula-desce="' + CS.esc(a.id) + '" data-modulo="' + CS.esc(m.id) + '"' + (ai === m.aulas.length - 1 ? " disabled" : "") + ">↓</button>" +
          '<button type="button" class="btn btn--contorno btn--pequeno" data-editar-aula="' + CS.esc(a.id) + '" data-modulo="' + CS.esc(m.id) + '">Editar</button>' +
          '<button type="button" class="btn btn--perigo btn--pequeno" data-excluir-aula="' + CS.esc(a.id) + '">Excluir</button>' +
          "</div></div>";
      }).join("");
      return '<section class="grade-modulo"><div class="grade-modulo__titulo" style="display:flex;gap:10px;flex-wrap:wrap;align-items:center">' +
        "<span style='flex:1;min-width:min(200px,100%)'>" + CS.esc(m.titulo) + "</span>" +
        '<button type="button" class="btn btn--contorno btn--pequeno" data-modulo-sobe="' + CS.esc(m.id) + '"' + (mi === 0 ? " disabled" : "") + ">↑ Módulo</button>" +
        '<button type="button" class="btn btn--contorno btn--pequeno" data-modulo-desce="' + CS.esc(m.id) + '"' + (mi === g.modulos.length - 1 ? " disabled" : "") + ">↓ Módulo</button>" +
        '<button type="button" class="btn btn--contorno btn--pequeno" data-editar-modulo="' + CS.esc(m.id) + '">Editar módulo</button>' +
        '<button type="button" class="btn btn--pequeno" data-nova-aula="' + CS.esc(m.id) + '">+ Aula</button>' +
        '<button type="button" class="btn btn--perigo btn--pequeno" data-excluir-modulo="' + CS.esc(m.id) + '">Excluir módulo</button>' +
        "</div>" + (aulas || '<div class="grade-aula"><span class="texto-suave">Sem aulas neste módulo.</span></div>') + "</section>";
    }).join("");
    el.innerHTML = html;
    ligarGrade();
  }

  function reordenar() {
    var modulos = estado.grade.modulos.map(function (m) { return m.id; });
    var aulas = [];
    estado.grade.modulos.forEach(function (m) {
      m.aulas.forEach(function (a, i) { aulas.push({ id: a.id, ordem: i }); });
    });
    return adminApi("/api/admin/cursos/" + encodeURIComponent(estado.gradeCursoId) + "/reordenar", {
      method: "POST", body: { modulos: modulos, aulas: aulas }
    }).then(function (r) {
      estado.grade.modulos = r.modulos;
      renderGrade();
    }).catch(function (e) { CS.toast(e.message, "erro"); carregarGrade(estado.gradeCursoId); });
  }

  function mover(lista, idx, delta) {
    var j = idx + delta;
    if (j < 0 || j >= lista.length) return false;
    var tmp = lista[idx]; lista[idx] = lista[j]; lista[j] = tmp;
    return true;
  }

  function ligarGrade() {
    var el = CS.$("#curso-grade-admin");
    CS.$("#btn-novo-modulo").addEventListener("click", function () {
      estado.editandoModulo = null;
      CS.$("#grade-form").innerHTML = formModulo(null);
      ligarFormModulo();
      CS.$("#grade-form").scrollIntoView({ behavior: "smooth" });
    });
    CS.$$("[data-editar-modulo]", el).forEach(function (b) {
      b.addEventListener("click", function () {
        var m = estado.grade.modulos.filter(function (x) { return String(x.id) === b.getAttribute("data-editar-modulo"); })[0];
        estado.editandoModulo = m.id;
        CS.$("#grade-form").innerHTML = formModulo(m);
        ligarFormModulo();
        CS.$("#grade-form").scrollIntoView({ behavior: "smooth" });
      });
    });
    CS.$$("[data-excluir-modulo]", el).forEach(function (b) {
      b.addEventListener("click", function () {
        confirmar(this, "Confirmar exclusão?", function () {
          adminApi("/api/admin/cursos/modulos/" + encodeURIComponent(b.getAttribute("data-excluir-modulo")), { method: "DELETE" })
            .then(function () { CS.toast("Módulo excluído."); carregarGrade(estado.gradeCursoId); })
            .catch(function (e) { CS.toast(e.message, "erro"); });
        });
      });
    });
    CS.$$("[data-nova-aula]", el).forEach(function (b) {
      b.addEventListener("click", function () {
        estado.editandoAula = null;
        estado.moduloAula = b.getAttribute("data-nova-aula");
        CS.$("#grade-form").innerHTML = formAula(null);
        ligarFormAula();
        CS.$("#grade-form").scrollIntoView({ behavior: "smooth" });
      });
    });
    CS.$$("[data-editar-aula]", el).forEach(function (b) {
      b.addEventListener("click", function () {
        var modulo = estado.grade.modulos.filter(function (x) { return String(x.id) === b.getAttribute("data-modulo"); })[0];
        var aula = modulo.aulas.filter(function (x) { return String(x.id) === b.getAttribute("data-editar-aula"); })[0];
        estado.editandoAula = aula.id;
        estado.moduloAula = modulo.id;
        CS.$("#grade-form").innerHTML = formAula(aula);
        ligarFormAula();
        CS.$("#grade-form").scrollIntoView({ behavior: "smooth" });
      });
    });
    CS.$$("[data-excluir-aula]", el).forEach(function (b) {
      b.addEventListener("click", function () {
        confirmar(this, "Confirmar exclusão?", function () {
          adminApi("/api/admin/cursos/aulas/" + encodeURIComponent(b.getAttribute("data-excluir-aula")), { method: "DELETE" })
            .then(function () { CS.toast("Aula excluída."); carregarGrade(estado.gradeCursoId); })
            .catch(function (e) { CS.toast(e.message, "erro"); });
        });
      });
    });
    CS.$$("[data-modulo-sobe]", el).forEach(function (b) {
      b.addEventListener("click", function () {
        var i = estado.grade.modulos.findIndex(function (x) { return String(x.id) === b.getAttribute("data-modulo-sobe"); });
        if (mover(estado.grade.modulos, i, -1)) reordenar();
      });
    });
    CS.$$("[data-modulo-desce]", el).forEach(function (b) {
      b.addEventListener("click", function () {
        var i = estado.grade.modulos.findIndex(function (x) { return String(x.id) === b.getAttribute("data-modulo-desce"); });
        if (mover(estado.grade.modulos, i, 1)) reordenar();
      });
    });
    function moverAula(attr, delta) {
      CS.$$("[" + attr + "]", el).forEach(function (b) {
        b.addEventListener("click", function () {
          var modulo = estado.grade.modulos.filter(function (x) { return String(x.id) === b.getAttribute("data-modulo"); })[0];
          var i = modulo.aulas.findIndex(function (x) { return String(x.id) === b.getAttribute(attr); });
          if (mover(modulo.aulas, i, delta)) reordenar();
        });
      });
    }
    moverAula("data-aula-sobe", -1);
    moverAula("data-aula-desce", 1);
  }

  function ligarFormModulo() {
    CS.$("#btn-cancelar-modulo").addEventListener("click", function () { CS.$("#grade-form").innerHTML = ""; });
    CS.$("#btn-salvar-modulo").addEventListener("click", function () {
      var btn = this;
      var corpo = { titulo: CS.$("#mod-titulo").value.trim() };
      btn.disabled = true;
      var req = estado.editandoModulo
        ? adminApi("/api/admin/cursos/" + encodeURIComponent(estado.gradeCursoId) + "/modulos/" + encodeURIComponent(estado.editandoModulo), { method: "PUT", body: corpo })
        : adminApi("/api/admin/cursos/" + encodeURIComponent(estado.gradeCursoId) + "/modulos", { method: "POST", body: corpo });
      req.then(function () {
        CS.toast("Módulo salvo!");
        CS.$("#grade-form").innerHTML = "";
        carregarGrade(estado.gradeCursoId);
      }).catch(function (e) {
        btn.disabled = false;
        CS.$("#modulo-erro").innerHTML = CS.erroHTML(e.message, false);
      });
    });
  }

  function ligarFormAula() {
    CS.$("#btn-cancelar-aula").addEventListener("click", function () { CS.$("#grade-form").innerHTML = ""; });
    CS.$("#btn-salvar-aula").addEventListener("click", function () {
      var btn = this;
      var corpo = {
        titulo: CS.$("#au-titulo").value.trim(),
        descricao: CS.$("#au-descricao").value.trim(),
        tipo: CS.$("#au-tipo").value,
        duracao_min: Number(CS.$("#au-duracao").value) || 0,
        video_url: CS.$("#au-video").value.trim() || null,
        conteudo_texto: CS.$("#au-texto").value,
        gratuita_preview: CS.$("#au-preview").checked
      };
      btn.disabled = true;
      var req = estado.editandoAula
        ? adminApi("/api/admin/cursos/modulos/" + encodeURIComponent(estado.moduloAula) + "/aulas/" + encodeURIComponent(estado.editandoAula), { method: "PUT", body: corpo })
        : adminApi("/api/admin/cursos/modulos/" + encodeURIComponent(estado.moduloAula) + "/aulas", { method: "POST", body: corpo });
      req.then(function () {
        CS.toast("Aula salva!");
        CS.$("#grade-form").innerHTML = "";
        carregarGrade(estado.gradeCursoId);
        carregarCursos();
      }).catch(function (e) {
        btn.disabled = false;
        CS.$("#aula-erro-admin").innerHTML = CS.erroHTML(e.message, false);
      });
    });
  }

  function carregarGrade(cursoId) {
    estado.gradeCursoId = cursoId;
    var el = CS.$("#curso-grade-admin");
    el.innerHTML = CS.carregandoHTML("Carregando módulos e aulas…");
    adminApi("/api/admin/cursos/" + encodeURIComponent(cursoId) + "/grade").then(function (r) {
      estado.grade = r;
      renderGrade();
      el.scrollIntoView({ behavior: "smooth" });
    }).catch(function (e) {
      el.innerHTML = CS.erroHTML(e.message, true);
      CS.ligarRetry(el, function () { carregarGrade(cursoId); });
    });
  }

  /* ---------------- Matrículas ---------------- */
  function renderMatriculas(matriculas, resumo) {
    var pagas = resumo.reduce(function (a, r) { return a + CS.num(r.pagas); }, 0);
    var pendentes = resumo.reduce(function (a, r) { return a + CS.num(r.pendentes); }, 0);
    var receita = resumo.reduce(function (a, r) { return a + CS.num(r.receita); }, 0);
    CS.$("#matriculas-resumo-admin").innerHTML = '<div class="resumo-numeros">' +
      '<div class="numero-card"><strong>' + pagas + "</strong><span>matrículas pagas</span></div>" +
      '<div class="numero-card"><strong>' + pendentes + "</strong><span>aguardando pagamento</span></div>" +
      '<div class="numero-card"><strong>' + CS.fmtBRL(receita) + "</strong><span>receita (ambiente de teste)</span></div></div>" +
      '<div class="lista-itens">' + resumo.map(function (r) {
        return '<article class="item-linha"><div class="item-linha__corpo"><strong>' + CS.esc(r.titulo) + "</strong>" +
          '<p class="texto-suave">' + r.pagas + " pagas · " + r.pendentes + " aguardando · " + r.concluidas + " concluídas · receita " + CS.fmtBRL(r.receita) + "</p></div></article>";
      }).join("") + "</div>";

    var el = CS.$("#matriculas-lista-admin");
    if (!matriculas.length) {
      el.innerHTML = '<div class="vazio">Nenhuma matrícula neste filtro.</div>';
      return;
    }
    el.innerHTML = '<div class="lista-itens">' + matriculas.map(function (m) {
      return '<article class="item-linha"><div class="item-linha__corpo">' +
        "<h3>" + CS.esc(m.aluna.nome) + "</h3>" +
        '<p class="texto-suave">' + CS.esc(m.curso.titulo) + " · " + CS.esc(CS.fmtTelefone(m.aluna.telefone)) + "</p>" +
        "<p>" + etiquetaMatricula(m.status) + ' <strong>' + CS.fmtBRL(m.valor_total) + "</strong>" +
        (m.com_kit ? ' <span class="etiqueta">Com kit</span>' : "") + "</p>" +
        '<div class="progresso-curso"><p>Progresso: <strong>' + m.progresso.percentual + "%</strong> (" + m.progresso.aulas_concluidas + " de " + m.progresso.total_aulas + " aulas)</p>" +
        '<div class="progresso-curso__trilha"><div class="progresso-curso__barra" style="width:' + m.progresso.percentual + '%"></div></div></div></div>' +
        '<div class="item-linha__acoes">' +
        '<button type="button" class="btn btn--contorno btn--pequeno" data-detalhe-matricula="' + CS.esc(m.id) + '">Detalhe</button>' +
        (m.status !== "cancelada" && m.status !== "concluida"
          ? '<button type="button" class="btn btn--perigo btn--pequeno" data-cancelar-matricula="' + CS.esc(m.id) + '">Cancelar</button>' : "") +
        "</div></article>";
    }).join("") + "</div>";

    CS.$$("[data-detalhe-matricula]", el).forEach(function (b) {
      b.addEventListener("click", function () { carregarDetalheMatricula(b.getAttribute("data-detalhe-matricula")); });
    });
    CS.$$("[data-cancelar-matricula]", el).forEach(function (b) {
      b.addEventListener("click", function () {
        confirmar(this, "Confirmar cancelamento?", function () {
          adminApi("/api/admin/cursos/matriculas/" + encodeURIComponent(b.getAttribute("data-cancelar-matricula")) + "/cancelar", { method: "POST", body: {} })
            .then(function () { CS.toast("Matrícula cancelada."); carregarMatriculas(); })
            .catch(function (e) { CS.toast(e.message, "erro"); });
        });
      });
    });
  }

  function carregarDetalheMatricula(id) {
    var el = CS.$("#matricula-detalhe-admin");
    el.innerHTML = CS.carregandoHTML("Carregando detalhe…");
    adminApi("/api/admin/cursos/matriculas/" + encodeURIComponent(id)).then(function (r) {
      var m = r.matricula;
      el.innerHTML = '<div class="painel-passo"><h3>' + CS.esc(m.aluna.nome) + " — " + CS.esc(m.curso.titulo) + "</h3>" +
        "<p>" + etiquetaMatricula(m.status) + " · " + CS.fmtBRL(m.valor_total) +
        (m.cupom_codigo ? " · cupom " + CS.esc(m.cupom_codigo) : "") +
        (m.pedido_kit ? " · kit: pedido " + CS.esc(m.pedido_kit.numero) + " (" + CS.esc(m.pedido_kit.status) + ")" : "") + "</p>" +
        '<div class="progresso-curso"><p>Progresso: <strong>' + r.progresso.percentual + "%</strong></p>" +
        '<div class="progresso-curso__trilha"><div class="progresso-curso__barra" style="width:' + r.progresso.percentual + '%"></div></div></div>' +
        '<div class="lista-itens">' + r.progresso.aulas.map(function (a) {
          return '<div class="grade-aula"><div class="grade-aula__titulo">' + CS.esc(a.titulo) + "</div>" +
            (a.concluida
              ? '<span class="etiqueta etiqueta--ok">Concluída · ' + CS.esc(CS.fmtDataHora(a.concluida_em)) + "</span>"
              : '<span class="etiqueta">Pendente</span>') + "</div>";
        }).join("") + "</div>" +
        (r.certificado
          ? '<p class="mt-2">Certificado: <strong>' + CS.esc(r.certificado.codigo) + "</strong>" +
            (r.certificado.revogado ? ' <span class="etiqueta etiqueta--erro">Revogado</span>' : ' <a href="' + CS.esc(r.certificado.url) + '" target="_blank" rel="noopener">Abrir certificado</a>') + "</p>"
          : '<p class="texto-suave mt-2">Certificado ainda não emitido (emite ao concluir 100%).</p>') +
        "</div>";
      el.scrollIntoView({ behavior: "smooth" });
    }).catch(function (e) {
      el.innerHTML = CS.erroHTML(e.message, true);
      CS.ligarRetry(el, function () { carregarDetalheMatricula(id); });
    });
  }

  function renderAlunas(alunas) {
    var el = CS.$("#alunas-lista-admin");
    if (!alunas.length) {
      el.innerHTML = '<div class="vazio">Nenhuma aluna ainda.</div>';
      return;
    }
    el.innerHTML = '<div class="lista-itens">' + alunas.map(function (a) {
      return '<article class="item-linha"><div class="item-linha__corpo"><h3>' + CS.esc(a.nome) + "</h3>" +
        '<p class="texto-suave">' + CS.esc(CS.fmtTelefone(a.telefone)) + " · " + a.ativas + " curso(s) ativo(s) · " + a.concluidas + " concluído(s)</p>" +
        a.cursos.map(function (c) {
          return "<p>" + CS.esc(c.titulo) + " — <strong>" + c.percentual + "%</strong> (" + c.aulas_concluidas + "/" + c.total_aulas + ") · " + CS.esc(c.status) + "</p>";
        }).join("") + "</div></article>";
    }).join("") + "</div>";
  }

  function carregarMatriculas() {
    var filtro = CS.$("#matriculas-filtro").value;
    var el = CS.$("#matriculas-lista-admin");
    el.innerHTML = CS.carregandoHTML("Carregando matrículas…");
    adminApi("/api/admin/cursos/matriculas" + (filtro ? "?status=" + encodeURIComponent(filtro) : ""))
      .then(function (r) { renderMatriculas(CS.asArray(r.matriculas), CS.asArray(r.resumo)); })
      .catch(function (e) { el.innerHTML = CS.erroHTML(e.message, true); CS.ligarRetry(el, carregarMatriculas); });
    adminApi("/api/admin/cursos/alunas")
      .then(function (r) { renderAlunas(CS.asArray(r.alunas)); })
      .catch(function () {});
  }
  CS.$("#matriculas-filtro").addEventListener("change", carregarMatriculas);

  /* ---------------- Certificados ---------------- */
  function carregarCertificados() {
    var el = CS.$("#certificados-lista-admin");
    el.innerHTML = CS.carregandoHTML("Carregando certificados…");
    adminApi("/api/admin/cursos/certificados").then(function (r) {
      var certs = CS.asArray(r.certificados);
      if (!certs.length) {
        el.innerHTML = '<div class="vazio">Nenhum certificado emitido ainda. Eles aparecem aqui quando uma aluna conclui 100% das aulas.</div>';
        return;
      }
      el.innerHTML = '<div class="lista-itens">' + certs.map(function (c) {
        return '<article class="item-linha"><div class="item-linha__corpo"><h3>' + CS.esc(c.nome_aluna) + "</h3>" +
          '<p class="texto-suave">' + CS.esc(c.curso_titulo) + " · " + CS.esc(String(c.carga_horas).replace(".", ",")) + "h · emitido em " + CS.esc(CS.fmtData(c.emitido_em)) + "</p>" +
          "<p>Código: <strong>" + CS.esc(c.codigo) + "</strong> " +
          (c.revogado ? '<span class="etiqueta etiqueta--erro">Revogado</span>' : '<span class="etiqueta etiqueta--ok">Válido</span>') + "</p></div>" +
          '<div class="item-linha__acoes">' +
          '<a class="btn btn--contorno btn--pequeno" href="' + CS.esc(c.url) + '" target="_blank" rel="noopener">Abrir</a>' +
          (!c.revogado ? '<button type="button" class="btn btn--perigo btn--pequeno" data-revogar-cert="' + CS.esc(c.id) + '">Revogar</button>' : "") +
          "</div></article>";
      }).join("") + "</div>";
      CS.$$("[data-revogar-cert]", el).forEach(function (b) {
        b.addEventListener("click", function () {
          confirmar(this, "Confirmar revogação?", function () {
            adminApi("/api/admin/cursos/certificados/" + encodeURIComponent(b.getAttribute("data-revogar-cert")) + "/revogar", {
              method: "POST", body: { motivo: "Revogado pela Carol no painel" }
            }).then(function () {
              CS.toast("Certificado revogado. A verificação pública já mostra inválido.");
              carregarCertificados();
            }).catch(function (e) { CS.toast(e.message, "erro"); });
          });
        });
      });
    }).catch(function (e) {
      el.innerHTML = CS.erroHTML(e.message, true);
      CS.ligarRetry(el, carregarCertificados);
    });
  }

  /* ---------------- Entrada ---------------- */
  limparFormCurso();

  window.PainelCursos = {
    carregar: function (aba) {
      if (aba === "cursos") carregarCursos();
      if (aba === "matriculas") carregarMatriculas();
      if (aba === "certificados") carregarCertificados();
    }
  };
})();
