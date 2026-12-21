/* CarolSol Novo — Planos de manutenção e pacotes (Etapa 4)
   Assinatura/compra com nome + WhatsApp e Pix simulado declarado.
   Os créditos aparecem na Minha área e são usados ao agendar. */
(function () {
  "use strict";
  var CS = window.CS;
  document.getElementById("ano").textContent = new Date().getFullYear();
  CS.carregarConfigPublica().then(CS.atualizarLinksWhats);

  var escolha = null; /* {tipo:'plano'|'pacote', id, nome, preco} */

  function cardPlano(p) {
    return '<article class="card"><h3>' + CS.esc(p.nome) + "</h3>" +
      (p.descricao ? '<p class="texto-suave">' + CS.esc(p.descricao) + "</p>" : "") +
      '<p class="card__preco">' + CS.fmtBRL(p.mensalidade) + " <small>/mês</small></p>" +
      '<div class="card__meta"><span>' + CS.esc(p.resumo_inclusos) + "</span>" +
      (p.desconto_extras_pct > 0 ? '<span class="etiqueta">' + p.desconto_extras_pct + "% nos extras</span>" : "") + "</div>" +
      '<p class="texto-suave">Créditos renovam todo mês. Ao agendar um serviço incluso, você usa o crédito e não paga sinal.</p>' +
      '<button type="button" class="btn btn--bloco" data-assinar="' + CS.esc(p.id) + '">Assinar este plano</button></article>';
  }

  function cardPacote(p) {
    return '<article class="card"><h3>' + CS.esc(p.nome) + "</h3>" +
      (p.descricao ? '<p class="texto-suave">' + CS.esc(p.descricao) + "</p>" : "") +
      '<p class="card__preco">' + CS.fmtBRL(p.preco_fechado) +
      (p.economia > 0 ? ' <small>você economiza ' + CS.fmtBRL(p.economia) + " x avulso</small>" : "") + "</p>" +
      '<div class="card__meta"><span>' + CS.esc(p.resumo_itens) + "</span>" +
      '<span class="etiqueta">válido por ' + p.validade_dias + " dias</span></div>" +
      '<button type="button" class="btn btn--bloco" data-comprar-pacote="' + CS.esc(p.id) + '">Comprar este pacote</button></article>';
  }

  function abrirCompra(tipo, item) {
    escolha = {
      tipo: tipo, id: item.id, nome: item.nome,
      preco: tipo === "plano" ? item.mensalidade : item.preco_fechado
    };
    CS.$("#compra-area").classList.remove("oculto");
    CS.$("#compra-titulo").textContent = (tipo === "plano" ? "Assinar: " : "Comprar: ") + item.nome +
      " — " + CS.fmtBRL(escolha.preco) + (tipo === "plano" ? "/mês" : "");
    CS.$("#compra-erro").innerHTML = "";
    CS.$("#compra-pix").innerHTML = "";
    var btn = CS.$("#btn-comprar");
    btn.classList.remove("oculto");
    btn.disabled = false;
    btn.textContent = tipo === "plano" ? "Assinar e gerar Pix" : "Comprar e gerar Pix";
    CS.$("#compra-area").scrollIntoView({ behavior: "smooth", block: "start" });
    CS.$("#compra-nome").focus({ preventScroll: true });
  }

  function mostrarPixCompra(resp, tipo) {
    var registro = tipo === "plano" ? resp.assinatura : resp.compra;
    var pixEl = CS.$("#compra-pix");
    var btn = CS.$("#btn-comprar");
    btn.classList.add("oculto");
    pixEl.innerHTML = '<div class="pix-caixa"><h3>Pague via Pix para ativar</h3>' +
      "<p>Valor: <strong>" + CS.fmtBRL(escolha.preco) + "</strong></p>" +
      '<p class="aviso-teste">Ambiente de teste — nenhum valor real será cobrado. Use o botão abaixo para simular o pagamento.</p>' +
      (registro.pix_copia_cola ? "<p>Copie o código Pix:</p><code>" + CS.esc(registro.pix_copia_cola) + "</code>" : "") +
      '<p class="mt-2"><button type="button" class="btn btn--bloco" id="btn-pagar-compra">Confirmar pagamento (teste)</button></p></div>';
    CS.$("#btn-pagar-compra").addEventListener("click", function () {
      var b = this;
      b.disabled = true;
      b.textContent = "Ativando…";
      var url = tipo === "plano"
        ? "/api/receita/assinaturas/" + encodeURIComponent(registro.id) + "/confirmar-teste"
        : "/api/receita/pacotes/compras/" + encodeURIComponent(registro.id) + "/confirmar-teste";
      CS.api(url, { method: "POST", body: {} }).then(function () {
        pixEl.innerHTML = '<div class="alerta alerta--ok" role="status"><strong>Tudo certo!</strong> ' +
          (tipo === "plano"
            ? "Seu plano está ativo e os créditos deste mês já estão na sua área."
            : "Seu pacote está ativo e o saldo já está na sua área.") +
          ' Ao agendar, o sistema oferece usar o benefício.</div>' +
          '<p><a class="btn btn--bloco" href="/agendar">Agendar agora</a></p>' +
          '<p><a class="btn btn--contorno btn--bloco" href="/minha-area">Ver meus créditos</a></p>';
      }).catch(function (e) {
        b.disabled = false;
        b.textContent = "Confirmar pagamento (teste)";
        CS.toast(e.message, "erro");
      });
    });
  }

  CS.$("#btn-comprar").addEventListener("click", function () {
    if (!escolha) return;
    var nome = CS.$("#compra-nome").value.trim();
    var telefone = CS.telDigitos(CS.$("#compra-telefone").value);
    var erroEl = CS.$("#compra-erro");
    if (nome.length < 2 || (telefone.length !== 12 && telefone.length !== 13)) {
      erroEl.innerHTML = CS.erroHTML("Informe seu nome e WhatsApp com DDD.", false);
      return;
    }
    var btn = this;
    btn.disabled = true;
    btn.textContent = "Gerando Pix…";
    var chamada = escolha.tipo === "plano"
      ? CS.api("/api/receita/assinar", { method: "POST", body: { nome: nome, telefone: telefone, plano_id: escolha.id } })
      : CS.api("/api/receita/pacotes/comprar", { method: "POST", body: { nome: nome, telefone: telefone, pacote_id: escolha.id } });
    chamada.then(function (resp) {
      erroEl.innerHTML = "";
      mostrarPixCompra(resp, escolha.tipo);
    }).catch(function (e) {
      btn.disabled = false;
      btn.textContent = escolha.tipo === "plano" ? "Assinar e gerar Pix" : "Comprar e gerar Pix";
      erroEl.innerHTML = CS.erroHTML(e.message, false);
    });
  });

  CS.$("#compra-telefone").addEventListener("input", function () {
    this.value = CS.mascaraTelefone(this.value);
  });

  function carregar() {
    CS.api("/api/receita/planos").then(function (resp) {
      var planos = resp.planos || [];
      CS.$("#planos-lista").innerHTML = planos.length
        ? '<div class="grade-cards">' + planos.map(cardPlano).join("") + "</div>"
        : '<div class="vazio">Nenhum plano publicado no momento. Chame a Carol no WhatsApp.</div>';
      if (resp.aviso_teste) {
        CS.$("#planos-aviso").innerHTML = '<div class="alerta alerta--aviso" role="note">' + CS.esc(resp.aviso_teste) + "</div>";
      }
      CS.$$("[data-assinar]").forEach(function (b) {
        b.addEventListener("click", function () {
          var plano = planos.filter(function (p) { return String(p.id) === b.getAttribute("data-assinar"); })[0];
          if (plano) abrirCompra("plano", plano);
        });
      });
    }).catch(function (e) {
      CS.$("#planos-lista").innerHTML = CS.erroHTML(e.message, true);
      CS.ligarRetry(CS.$("#planos-lista"), carregar);
    });

    CS.api("/api/receita/pacotes").then(function (resp) {
      var pacotes = resp.pacotes || [];
      CS.$("#pacotes-lista").innerHTML = pacotes.length
        ? '<div class="grade-cards">' + pacotes.map(cardPacote).join("") + "</div>"
        : '<div class="vazio">Nenhum pacote publicado no momento.</div>';
      CS.$$("[data-comprar-pacote]").forEach(function (b) {
        b.addEventListener("click", function () {
          var pacote = pacotes.filter(function (p) { return String(p.id) === b.getAttribute("data-comprar-pacote"); })[0];
          if (pacote) abrirCompra("pacote", pacote);
        });
      });
    }).catch(function (e) {
      CS.$("#pacotes-lista").innerHTML = CS.erroHTML(e.message, true);
      CS.ligarRetry(CS.$("#pacotes-lista"), carregar);
    });
  }

  carregar();
})();
