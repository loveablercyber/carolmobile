/* Invisible Academy — player da aula: vídeo/texto, progresso e certificado. */
(function () {
  "use strict";
  var CS = window.CS;
  document.getElementById("ano").textContent = new Date().getFullYear();
  CS.carregarConfigPublica().then(CS.atualizarLinksWhats);

  var partes = window.location.pathname.split("/").filter(Boolean);
  var slug = partes[1] || "";
  var aulaId = partes[3] || "";
  var estado = { dados: null, videoEl: null, ultimoSave: 0 };

  function salvarProgresso(corpo) {
    return CS.api("/api/cursos/aulas/" + encodeURIComponent(aulaId) + "/progresso", {
      method: "POST", body: corpo
    });
  }

  function renderVideo(aula) {
    var el = CS.$("#aula-video");
    if (aula.tipo !== "video") { el.innerHTML = ""; return; }
    if (aula.video && aula.video.tipo === "iframe") {
      el.innerHTML = '<div class="player-video"><iframe src="' + CS.esc(aula.video.src) +
        '" title="Vídeo da aula" allow="accelerometer; autoplay; encrypted-media; picture-in-picture" allowfullscreen loading="lazy"></iframe></div>';
      return;
    }
    if (aula.video && aula.video.tipo === "video") {
      el.innerHTML = '<div class="player-video"><video controls playsinline preload="metadata" src="' + CS.esc(aula.video.src) + '"></video></div>';
      estado.videoEl = el.querySelector("video");
      if (aula.posicao_segundos > 0) {
        estado.videoEl.addEventListener("loadedmetadata", function () {
          try { estado.videoEl.currentTime = aula.posicao_segundos; } catch (e) { /* posição fora do vídeo */ }
        });
      }
      estado.videoEl.addEventListener("timeupdate", function () {
        var agora = Date.now();
        if (agora - estado.ultimoSave < 15000) return;
        estado.ultimoSave = agora;
        salvarProgresso({ posicao_segundos: Math.floor(estado.videoEl.currentTime) }).catch(function () { /* salva de novo depois */ });
      });
      estado.videoEl.addEventListener("pause", function () {
        salvarProgresso({ posicao_segundos: Math.floor(estado.videoEl.currentTime) }).catch(function () {});
      });
      return;
    }
    el.innerHTML = '<div class="player-placeholder"><strong style="font-size:1.3rem">Vídeo desta aula em preparação</strong>' +
      "<p>A Carol está gravando/subindo o vídeo real desta aula. Enquanto isso, estude o conteúdo em texto abaixo — ele já traz o passo a passo completo.</p></div>";
  }

  function renderNavegacao(dados) {
    var m = dados.matricula;
    CS.$("#aula-progresso").innerHTML = m
      ? '<div class="progresso-curso"><p><strong>' + m.percentual + "% concluído</strong> · " + m.aulas_concluidas + " de " + m.total_aulas + " aulas</p>" +
        '<div class="progresso-curso__trilha"><div class="progresso-curso__barra" style="width:' + m.percentual + '%"></div></div></div>'
      : '<p class="texto-suave">Você está assistindo à demonstração gratuita. <a href="/cursos/' + CS.esc(slug) + '#matricula">Matricule-se</a> para liberar todas as aulas e salvar seu progresso.</p>';
    CS.$("#aula-navegacao").innerHTML = dados.navegacao.map(function (a) {
      var check = a.concluida ? '<span class="aula-check feita">✓</span>' : '<span class="aula-check"></span>';
      var selos = a.gratuita_preview ? ' <span class="etiqueta etiqueta--ok">Grátis</span>' : "";
      if (!a.acessivel) selos += ' <span class="etiqueta">Alunas</span>';
      var href = a.acessivel ? "/cursos/" + slug + "/aula/" + a.id : "/cursos/" + slug + "#matricula";
      return '<a class="aula-nav-item' + (a.atual ? " atual" : "") + (a.acessivel ? "" : " bloqueada") + '" href="' + CS.esc(href) + '">' +
        check + "<span>" + CS.esc(a.titulo) + selos + "</span></a>";
    }).join("");
  }

  function renderAcoes(dados) {
    var aula = dados.aula;
    var m = dados.matricula;
    var el = CS.$("#aula-acoes");
    var anterior = dados.anterior_id
      ? '<a class="btn btn--contorno" href="/cursos/' + CS.esc(slug) + "/aula/" + CS.esc(dados.anterior_id) + '">← Aula anterior</a>' : "";
    var proxima = dados.proxima_id
      ? '<a class="btn btn--contorno" href="/cursos/' + CS.esc(slug) + "/aula/" + CS.esc(dados.proxima_id) + '">Próxima aula →</a>' : "";
    if (!m) {
      el.innerHTML = '<div class="alerta alerta--info">Esta é a aula de demonstração gratuita. Para assistir às demais e receber o certificado, matricule-se.</div>' +
        '<p><a class="btn btn--grande" href="/cursos/' + CS.esc(slug) + '#matricula">Quero me matricular</a></p>' +
        '<p class="mt-1">' + anterior + " " + proxima + "</p>";
      return;
    }
    var concluir = aula.concluida
      ? '<span class="etiqueta etiqueta--ok" style="font-size:1rem;padding:10px 16px">Aula concluída ✓</span>'
      : '<button type="button" class="btn" id="btn-concluir-aula">Marcar aula como concluída</button>';
    el.innerHTML = '<div class="agendamento-card__acoes">' + concluir + anterior + proxima + "</div>";
    var btn = CS.$("#btn-concluir-aula");
    if (btn) {
      btn.addEventListener("click", function () {
        btn.disabled = true; btn.textContent = "Salvando…";
        var corpo = { concluida: true };
        if (estado.videoEl) corpo.posicao_segundos = Math.floor(estado.videoEl.currentTime);
        salvarProgresso(corpo).then(function (r) {
          CS.toast("Aula concluída! Progresso: " + r.curso_progresso.percentual + "%");
          if (r.certificado) {
            CS.$("#aula-certificado").innerHTML =
              '<div class="alerta alerta--ok"><strong>Parabéns! Você concluiu o curso!</strong> Seu certificado foi emitido automaticamente.</div>' +
              '<p><a class="btn btn--grande" href="' + CS.esc(r.certificado.url) + '">Baixar / imprimir meu certificado</a></p>';
          }
          carregar();
        }).catch(function (e) {
          btn.disabled = false; btn.textContent = "Marcar aula como concluída";
          CS.toast(e.message, "erro");
        });
      });
    }
  }

  function carregar() {
    CS.api("/api/cursos/aulas/" + encodeURIComponent(aulaId)).then(function (dados) {
      estado.dados = dados;
      document.title = dados.aula.titulo + " — Invisible Academy";
      CS.$("#aula-voltar-curso").href = "/cursos/" + dados.curso.slug;
      CS.$("#aula-curso-nome").textContent = dados.curso.titulo + " · " + dados.modulo_titulo;
      CS.$("#aula-titulo").textContent = dados.aula.titulo;
      CS.$("#aula-meta").innerHTML =
        '<span class="etiqueta">' + (dados.aula.tipo === "video" ? "Vídeo" : "Texto") + " · " + CS.fmtDur(dados.aula.duracao_min) + "</span>" +
        (dados.aula.gratuita_preview ? ' <span class="etiqueta etiqueta--ok">Demonstração gratuita</span>' : "") +
        (dados.aula.descricao ? '<span class="texto-suave"> ' + CS.esc(dados.aula.descricao) + "</span>" : "");
      renderVideo(dados.aula);
      CS.$("#aula-texto").innerHTML = dados.aula.conteudo_texto
        ? '<div class="aula-texto">' + CS.esc(dados.aula.conteudo_texto) + "</div>"
        : "";
      renderNavegacao(dados);
      renderAcoes(dados);
      if (dados.matricula && dados.matricula.status === "concluida") {
        CS.api("/api/cursos/meus-cursos/" + encodeURIComponent(dados.matricula.id) + "/certificado")
          .then(function (r) {
            if (r.certificado && !r.certificado.revogado) {
              CS.$("#aula-certificado").innerHTML =
                '<p><a class="btn btn--marrom" href="' + CS.esc(r.certificado.url) + '">Baixar / imprimir certificado</a></p>';
            }
          }).catch(function () {});
      }
      CS.$("#aula-carregando").classList.add("oculto");
      CS.$("#aula-conteudo").classList.remove("oculto");
      CS.$("#aula-erro").innerHTML = "";
    }).catch(function (e) {
      CS.$("#aula-carregando").classList.add("oculto");
      var entrar = e.status === 401 || e.status === 403
        ? '<p><a class="btn" href="/minha-area">Entrar na minha área</a> <a class="btn btn--contorno" href="/cursos/' + CS.esc(slug) + '">Ver o curso</a></p>'
        : "";
      CS.$("#aula-erro").innerHTML = CS.erroHTML(e.message, true) + entrar;
      CS.ligarRetry(CS.$("#aula-erro"), carregar);
    });
  }
  carregar();
})();
