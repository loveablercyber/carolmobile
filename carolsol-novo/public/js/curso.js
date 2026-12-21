/* Invisible Academy — página do curso: grade, kit, cupom e matrícula. */
(function () {
  "use strict";
  var CS = window.CS;
  document.getElementById("ano").textContent = new Date().getFullYear();
  CS.carregarConfigPublica().then(CS.atualizarLinksWhats);

  var partes = window.location.pathname.split("/").filter(Boolean);
  var slug = partes[1] || "";
  var estado = { curso: null, cotacao: null, comKit: false, cupom: "" };

  function precoHTML(c) {
    return c.promocional
      ? CS.fmtBRL(c.preco) + ' <small>' + CS.fmtBRL(c.preco_cheio) + "</small>"
      : CS.fmtBRL(c.preco);
  }

  function renderGrade(grade, curso) {
    var el = CS.$("#curso-grade");
    if (!grade.length) {
      el.innerHTML = '<div class="vazio">A grade deste curso está sendo montada. Fale com a Carol no WhatsApp.</div>';
      return;
    }
    el.innerHTML = grade.map(function (m) {
      var aulas = m.aulas.map(function (a) {
        var selos = "";
        if (a.gratuita_preview) selos += ' <span class="etiqueta etiqueta--ok">Demonstração gratuita</span>';
        if (a.concluida) selos += ' <span class="etiqueta etiqueta--ok">Concluída ✓</span>';
        if (!a.acessivel) selos += ' <span class="etiqueta">Exclusiva para alunas</span>';
        var acao = a.acessivel
          ? '<a class="btn btn--pequeno" href="/cursos/' + CS.esc(curso.slug) + "/aula/" + CS.esc(a.id) + '">' +
            (a.concluida ? "Revisar aula" : "Assistir") + "</a>"
          : '<a class="btn btn--contorno btn--pequeno" href="#matricula">Matricular</a>';
        return '<div class="grade-aula"><div class="grade-aula__titulo">' + CS.esc(a.titulo) + selos +
          (a.descricao ? '<div class="grade-aula__meta">' + CS.esc(a.descricao) + "</div>" : "") + "</div>" +
          '<span class="grade-aula__meta">' + (a.tipo === "video" ? "Vídeo" : "Texto") + " · " + CS.fmtDur(a.duracao_min) + "</span>" +
          acao + "</div>";
      }).join("");
      return '<section class="grade-modulo"><h3 class="grade-modulo__titulo">' + CS.esc(m.titulo) + "</h3>" + aulas + "</section>";
    }).join("");
  }

  function renderMinhaMatricula(minha, curso) {
    var el = CS.$("#curso-minha-matricula");
    var cta = CS.$("#curso-cta");
    if (!minha) {
      el.innerHTML = "";
      cta.innerHTML = '<p><a class="btn btn--grande" href="#matricula">Quero me matricular</a></p>';
      return;
    }
    if (minha.status === "aguardando_pagamento") {
      el.innerHTML = '<div class="alerta alerta--aviso">Sua matrícula aguarda o pagamento de ' + CS.fmtBRL(minha.valor_total) +
        '. <button type="button" class="btn btn--pequeno" id="btn-pagar-pendente">Simular pagamento (teste)</button></div>';
      CS.$("#btn-pagar-pendente").addEventListener("click", function () { confirmarPagamento(minha.id, this); });
      cta.innerHTML = "";
      CS.$("#matricula-form").classList.add("oculto");
      return;
    }
    var p = minha.progresso || {};
    var cert = minha.certificado && !minha.certificado.revogado
      ? '<p><a class="btn btn--marrom" href="' + CS.esc(minha.certificado.url) + '">Baixar / imprimir certificado</a></p>'
      : "";
    el.innerHTML = '<div class="alerta alerta--ok">Você está matriculada! Progresso: <strong>' + (p.percentual || 0) + "%</strong> (" +
      (p.aulas_concluidas || 0) + " de " + (p.total_aulas || 0) + " aulas).</div>" +
      '<div class="progresso-curso"><div class="progresso-curso__trilha"><div class="progresso-curso__barra" style="width:' + (p.percentual || 0) + '%"></div></div></div>' + cert;
    var destino = p.proxima_aula_id
      ? "/cursos/" + curso.slug + "/aula/" + p.proxima_aula_id
      : "/minha-area";
    cta.innerHTML = '<p><a class="btn btn--grande" href="' + CS.esc(destino) + '">' +
      (minha.status === "concluida" ? "Revisar o curso" : "Continuar de onde parei") + "</a></p>";
    CS.$("#matricula").classList.add("oculto");
  }

  function renderKit(curso) {
    var el = CS.$("#mat-kit");
    if (!curso.kit) { el.innerHTML = ""; return; }
    el.innerHTML =
      '<label class="check-grande" id="mat-kit-label">' +
      '<input type="checkbox" id="mat-com-kit">' +
      '<span><span class="check-grande__titulo">Adicionar ' + CS.esc(curso.kit.nome) + "</span>" +
      '<span class="check-grande__meta" style="display:block">Materiais de treino da Sol Hair Closet, entregues em casa ou retirados no salão. O pedido fica vinculado à sua matrícula.</span></span>' +
      '<span class="check-grande__preco">' + CS.fmtBRL(curso.kit.preco) + "</span></label>";
    CS.$("#mat-com-kit").addEventListener("change", function () {
      estado.comKit = this.checked;
      CS.$("#mat-kit-label").classList.toggle("selecionado", this.checked);
      CS.$("#mat-endereco").classList.toggle("oculto", !this.checked);
      cotar();
    });
  }

  function renderResumo(cot) {
    var el = CS.$("#mat-resumo");
    if (!cot) { el.innerHTML = ""; return; }
    var linhas = cot.componentes.map(function (c) {
      var total = c.rotulo === "Total";
      return '<div class="totais__linha' + (total ? " totais__total" : "") + '"><span>' + CS.esc(c.rotulo) + "</span><span>" +
        (c.valor < 0 ? "−" + CS.fmtBRL(Math.abs(c.valor)) : CS.fmtBRL(c.valor)) + "</span></div>";
    }).join("");
    el.innerHTML = '<div class="resumo"><h3>Resumo da matrícula</h3>' + linhas +
      (cot.ambiente_teste ? '<p class="aviso-teste">Ambiente de teste: o Pix é simulado e nenhum dinheiro real é movimentado.</p>' : "") +
      "</div>";
  }

  function cotar() {
    if (!estado.curso) return Promise.resolve();
    return CS.api("/api/cursos/cotacao", {
      method: "POST",
      body: { curso_id: estado.curso.id, com_kit: estado.comKit, cupom_codigo: estado.cupom || null }
    }).then(function (cot) {
      estado.cotacao = cot;
      CS.$("#matricula-erro").innerHTML = "";
      renderResumo(cot);
    }).catch(function (e) {
      CS.$("#matricula-erro").innerHTML = CS.erroHTML(e.message, false);
    });
  }

  function confirmarPagamento(matriculaId, btn) {
    if (btn) btn.disabled = true;
    CS.api("/api/cursos/matriculas/" + encodeURIComponent(matriculaId) + "/confirmar-teste", { method: "POST", body: {} })
      .then(function () {
        CS.toast("Pagamento confirmado! Curso liberado.");
        CS.$("#matricula-pix").innerHTML =
          '<div class="alerta alerta--ok"><strong>Matrícula ativa!</strong> Suas aulas já estão liberadas. ' +
          'Entre em Minha área com o código do seu WhatsApp para acompanhar o progresso e o certificado.</div>' +
          '<p><a class="btn btn--grande" href="/minha-area">Ir para Minha área → Meus cursos</a></p>';
        carregar();
      })
      .catch(function (e) {
        if (btn) btn.disabled = false;
        CS.toast(e.message, "erro");
      });
  }

  function mostrarPix(resp) {
    var m = resp.matricula;
    CS.$("#matricula-form").classList.add("oculto");
    var pixEl = CS.$("#matricula-pix");
    pixEl.classList.remove("oculto");
    pixEl.innerHTML =
      '<div class="pix-caixa"><h3>Pague com Pix para liberar o curso</h3>' +
      "<p>Total: <strong>" + CS.fmtBRL(m.valor_total) + "</strong>" +
      (m.com_kit ? " (curso + kit de materiais)" : "") + "</p>" +
      (resp.ambiente_teste ? '<p class="aviso-teste">Ambiente de teste: use o botão abaixo para simular o pagamento. Nenhum dinheiro real é movimentado.</p>' : "") +
      "<p>Pix copia e cola:</p><code>" + CS.esc(m.pix_copia_cola || "") + "</code>" +
      '<button type="button" class="btn btn--contorno" id="btn-copiar-pix">Copiar código Pix</button> ' +
      '<button type="button" class="btn" id="btn-simular-pix">Simular pagamento (teste)</button>' +
      (resp.pedido_kit ? '<p class="texto-suave mt-1">Pedido do kit: <strong>' + CS.esc(resp.pedido_kit.numero) + "</strong> — acompanhe em Minha área → Meus pedidos.</p>" : "") +
      "</div>";
    CS.$("#btn-copiar-pix").addEventListener("click", function () {
      if (navigator.clipboard) navigator.clipboard.writeText(m.pix_copia_cola || "").then(function () { CS.toast("Código Pix copiado!"); });
    });
    CS.$("#btn-simular-pix").addEventListener("click", function () { confirmarPagamento(m.id, this); });
    pixEl.scrollIntoView({ behavior: "smooth" });
  }

  var telEl = CS.$("#mat-telefone");
  telEl.addEventListener("input", function () { telEl.value = CS.mascaraTelefone(telEl.value); });

  CS.$("#btn-mat-cupom").addEventListener("click", function () {
    estado.cupom = CS.$("#mat-cupom").value.trim().toUpperCase();
    cotar().then(function () {
      if (estado.cotacao && estado.cotacao.desconto_cupom > 0) CS.toast("Cupom aplicado!");
    });
  });

  CS.$("#btn-matricular").addEventListener("click", function () {
    var btn = this;
    var nome = CS.$("#mat-nome").value.trim();
    var telefone = CS.telDigitos(telEl.value);
    if (nome.length < 2) { CS.$("#matricula-erro").innerHTML = CS.erroHTML("Informe seu nome completo (vai no certificado).", false); return; }
    if (telefone.length !== 12 && telefone.length !== 13) { CS.$("#matricula-erro").innerHTML = CS.erroHTML("Informe um WhatsApp válido com DDD.", false); return; }
    var endereco = null;
    if (estado.comKit && CS.$("#mat-cep").value.trim()) {
      endereco = {
        destinatario: nome, cep: CS.$("#mat-cep").value, rua: CS.$("#mat-rua").value.trim(),
        numero: CS.$("#mat-numero").value.trim(), bairro: CS.$("#mat-bairro").value.trim(),
        cidade: CS.$("#mat-cidade").value.trim(), estado: CS.$("#mat-estado").value.trim()
      };
    }
    btn.disabled = true; btn.textContent = "Gerando sua matrícula…";
    CS.api("/api/cursos/matricular", {
      method: "POST",
      body: {
        curso_id: estado.curso.id, nome: nome, telefone: telefone,
        email: CS.$("#mat-email").value.trim() || null,
        com_kit: estado.comKit, cupom_codigo: estado.cupom || null, endereco: endereco
      }
    }).then(function (resp) {
      btn.disabled = false; btn.textContent = "Matricular e gerar Pix";
      if (resp.ja_matriculada) CS.toast(resp.instrucao_pagamento || "Matrícula já existente.");
      mostrarPix(resp);
    }).catch(function (e) {
      btn.disabled = false; btn.textContent = "Matricular e gerar Pix";
      CS.$("#matricula-erro").innerHTML = CS.erroHTML(e.message, false);
    });
  });

  function carregar() {
    CS.api("/api/cursos/" + encodeURIComponent(slug)).then(function (raw) {
      var curso = raw.curso;
      estado.curso = curso;
      document.title = curso.titulo + " — Invisible Academy";
      CS.$("#curso-foto").src = curso.foto_url || "";
      CS.$("#curso-foto").alt = curso.titulo;
      CS.$("#curso-nivel").textContent = curso.nivel;
      CS.$("#curso-carga").textContent = String(curso.carga_horas).replace(".", ",") + "h de carga";
      CS.$("#curso-aulas").textContent = curso.total_aulas + " aulas";
      CS.$("#curso-titulo").textContent = curso.titulo;
      CS.$("#curso-subtitulo").textContent = curso.subtitulo || "";
      CS.$("#curso-descricao").textContent = curso.descricao || "";
      CS.$("#curso-preco").innerHTML = precoHTML(curso);
      renderGrade(CS.asArray(raw.grade), curso);
      renderKit(curso);
      renderMinhaMatricula(raw.minha_matricula, curso);
      CS.$("#curso-carregando").classList.add("oculto");
      CS.$("#curso-conteudo").classList.remove("oculto");
      cotar();
    }).catch(function (e) {
      CS.$("#curso-carregando").classList.add("oculto");
      CS.$("#curso-erro").innerHTML = CS.erroHTML(e.message, true) +
        '<p><a class="btn btn--contorno" href="/cursos">Ver todos os cursos</a></p>';
      CS.ligarRetry(CS.$("#curso-erro"), carregar);
    });
  }
  carregar();
})();
