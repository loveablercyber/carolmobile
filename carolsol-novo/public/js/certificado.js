/* Invisible Academy — certificado imprimível + verificação pública. */
(function () {
  "use strict";
  var CS = window.CS;
  document.getElementById("ano").textContent = new Date().getFullYear();

  var partes = window.location.pathname.split("/").filter(Boolean);
  var codigo = (partes[1] || "").toUpperCase();

  function verificar(cod) {
    return CS.api("/api/cursos/certificados/verificar/" + encodeURIComponent(cod));
  }

  function renderVerificacao(el, r) {
    if (r.valido) {
      el.innerHTML = '<div class="alerta alerta--ok"><strong>Certificado válido.</strong> ' +
        CS.esc(r.certificado.nome_aluna) + " concluiu " + CS.esc(r.certificado.curso_titulo) +
        " (" + CS.esc(String(r.certificado.carga_horas).replace(".", ",")) + "h) em " + CS.esc(CS.fmtData(r.certificado.emitido_em)) + ".</div>";
    } else {
      el.innerHTML = '<div class="alerta alerta--erro"><strong>Certificado não válido.</strong> ' + CS.esc(r.mensagem) + "</div>";
    }
  }

  CS.$("#btn-verificar").addEventListener("click", function () {
    var cod = CS.$("#verificar-codigo").value.trim().toUpperCase();
    if (!cod) return;
    verificar(cod).then(function (r) {
      renderVerificacao(CS.$("#verificar-resultado"), r);
    }).catch(function (e) {
      CS.$("#verificar-resultado").innerHTML = CS.erroHTML(e.message, false);
    });
  });

  CS.$("#btn-imprimir").addEventListener("click", function () { window.print(); });

  verificar(codigo).then(function (r) {
    CS.$("#cert-carregando").classList.add("oculto");
    CS.$("#cert-conteudo").classList.remove("oculto");
    renderVerificacao(CS.$("#cert-status"), r);
    if (r.valido) {
      var c = r.certificado;
      document.title = "Certificado de " + c.nome_aluna + " — Invisible Academy";
      CS.$("#cert-nome").textContent = c.nome_aluna;
      CS.$("#cert-curso").textContent = c.curso_titulo;
      CS.$("#cert-detalhes").textContent =
        "Carga horária: " + String(c.carga_horas).replace(".", ",") + " horas · Emitido em " + CS.fmtData(c.emitido_em);
      CS.$("#cert-codigo").textContent = c.codigo;
      CS.$("#cert-codigo-link").textContent = c.codigo;
    } else {
      CS.$("#cert-caixa").classList.add("oculto");
      CS.$("#btn-imprimir").classList.add("oculto");
    }
  }).catch(function (e) {
    CS.$("#cert-carregando").classList.add("oculto");
    CS.$("#cert-erro").innerHTML = CS.erroHTML(e.message, true);
    CS.ligarRetry(CS.$("#cert-erro"), function () { window.location.reload(); });
  });
})();
