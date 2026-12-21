/* Sol Hair Closet — sacola compartilhada (localStorage + validação no servidor).
   A sacola guarda só produto/variante/quantidade + exibição; preço, frete,
   cupom e total vêm sempre de POST /api/loja/sacola/validar. */
(function () {
  "use strict";
  var CS = window.CS;
  var CHAVE = "cs_sacola_v1";
  var CHAVE_CUPOM = "cs_sacola_cupom";

  function ler() {
    try {
      var bruto = JSON.parse(localStorage.getItem(CHAVE) || "[]");
      return Array.isArray(bruto) ? bruto : [];
    } catch (e) { return []; }
  }
  function gravar(itens) {
    try { localStorage.setItem(CHAVE, JSON.stringify(itens)); } catch (e) { /* sem storage */ }
    atualizarContadores();
    document.dispatchEvent(new CustomEvent("cs-sacola-mudou"));
  }
  function cupomAtual() {
    try { return localStorage.getItem(CHAVE_CUPOM) || ""; } catch (e) { return ""; }
  }
  function gravarCupom(codigo) {
    try {
      if (codigo) localStorage.setItem(CHAVE_CUPOM, codigo);
      else localStorage.removeItem(CHAVE_CUPOM);
    } catch (e) { /* sem storage */ }
  }

  function totalItens() {
    return ler().reduce(function (acc, i) { return acc + (Number(i.quantidade) || 0); }, 0);
  }

  function adicionar(item) {
    var itens = ler();
    var existente = itens.filter(function (i) {
      return String(i.produto_id) === String(item.produto_id) &&
        String(i.variante_id || "") === String(item.variante_id || "");
    })[0];
    if (existente) {
      existente.quantidade = Math.min(99, (Number(existente.quantidade) || 1) + (Number(item.quantidade) || 1));
    } else {
      itens.push({
        produto_id: item.produto_id,
        variante_id: item.variante_id || null,
        quantidade: Math.min(99, Math.max(1, Number(item.quantidade) || 1)),
        nome: item.nome || "Produto",
        variante_nome: item.variante_nome || null,
        foto: item.foto || null,
        slug: item.slug || null
      });
    }
    gravar(itens);
  }

  function definirQuantidade(produtoId, varianteId, quantidade) {
    var itens = ler();
    itens = itens.map(function (i) {
      if (String(i.produto_id) === String(produtoId) && String(i.variante_id || "") === String(varianteId || "")) {
        i.quantidade = Math.max(1, Math.min(99, Number(quantidade) || 1));
      }
      return i;
    });
    gravar(itens);
  }

  function remover(produtoId, varianteId) {
    gravar(ler().filter(function (i) {
      return !(String(i.produto_id) === String(produtoId) && String(i.variante_id || "") === String(varianteId || ""));
    }));
  }

  function limpar() {
    gravar([]);
    gravarCupom("");
  }

  function substituir(itensNovos) {
    gravar((itensNovos || []).map(function (i) {
      return {
        produto_id: i.produto_id, variante_id: i.variante_id || null,
        quantidade: Math.max(1, Math.min(99, Number(i.quantidade) || 1)),
        nome: i.nome || "Produto", variante_nome: i.variante_nome || null,
        foto: i.foto || null, slug: i.slug || null
      };
    }));
  }

  function atualizarContadores() {
    var total = totalItens();
    CS.$$("[data-sacola-contador]").forEach(function (el) {
      el.textContent = String(total);
      el.classList.toggle("oculto", total === 0);
    });
  }

  /* ---------- Drawer ---------- */
  var validacaoAtual = null;

  function garantirDrawer() {
    if (CS.$("#sacola-raiz")) return;
    var raiz = document.createElement("div");
    raiz.id = "sacola-raiz";
    raiz.innerHTML =
      '<div class="sacola-fundo oculto" data-sacola-fundo></div>' +
      '<aside class="sacola oculto" id="sacola" role="dialog" aria-modal="true" aria-labelledby="sacola-titulo">' +
      '<div class="sacola__topo"><h2 id="sacola-titulo">Sua sacola</h2>' +
      '<button type="button" class="sacola__fechar" data-sacola-fechar aria-label="Fechar sacola">×</button></div>' +
      '<div class="sacola__corpo" id="sacola-corpo"></div>' +
      '<div class="sacola__rodape" id="sacola-rodape"></div></aside>';
    document.body.appendChild(raiz);
    CS.$("[data-sacola-fechar]", raiz).addEventListener("click", fechar);
    CS.$("[data-sacola-fundo]", raiz).addEventListener("click", fechar);
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") fechar();
    });
  }

  function abrir() {
    garantirDrawer();
    CS.$("[data-sacola-fundo]").classList.remove("oculto");
    CS.$("#sacola").classList.remove("oculto");
    document.body.style.overflow = "hidden";
    renderizar();
  }
  function fechar() {
    var fundo = CS.$("[data-sacola-fundo]");
    var sacola = CS.$("#sacola");
    if (fundo) fundo.classList.add("oculto");
    if (sacola) sacola.classList.add("oculto");
    document.body.style.overflow = "";
  }
  function estaAberta() {
    var s = CS.$("#sacola");
    return Boolean(s && !s.classList.contains("oculto"));
  }

  function htmlTotais(v) {
    var linhas = "";
    linhas += '<div class="totais__linha"><span>Produtos</span><span>' + CS.fmtBRL(v.subtotal) + "</span></div>";
    if (v.desconto_cupom > 0) linhas += '<div class="totais__linha"><span>Cupom ' + CS.esc(v.cupom ? v.cupom.codigo : "") + '</span><span>−' + CS.fmtBRL(v.desconto_cupom) + "</span></div>";
    if (v.desconto_pix > 0) linhas += '<div class="totais__linha"><span>Pix −' + CS.esc(v.pix_pct) + '%</span><span>−' + CS.fmtBRL(v.desconto_pix) + "</span></div>";
    linhas += '<div class="totais__linha"><span>' + (v.frete_gratis ? "Frete grátis" : "Frete") + "</span><span>" +
      (v.frete_gratis ? "Grátis" : CS.fmtBRL(v.frete)) + "</span></div>";
    linhas += '<div class="totais__linha totais__total"><span>Total no Pix</span><span data-sacola-total>' + CS.fmtBRL(v.total) + "</span></div>";
    return '<div class="totais">' + linhas + "</div>";
  }

  function renderizar() {
    var corpo = CS.$("#sacola-corpo");
    var rodape = CS.$("#sacola-rodape");
    if (!corpo) return;
    var itens = ler();
    if (!itens.length) {
      corpo.innerHTML = '<div class="vazio">Sua sacola está vazia.<br><a href="/loja">Ver produtos da loja</a></div>';
      rodape.innerHTML = '<button type="button" class="btn btn--bloco" data-sacola-continuar>Continuar comprando</button>';
      CS.$("[data-sacola-continuar]", rodape).addEventListener("click", fechar);
      return;
    }
    corpo.innerHTML = CS.carregandoHTML("Conferindo preços e estoque…");
    rodape.innerHTML = "";
    validar().then(function (v) {
      validacaoAtual = v;
      var porChave = {};
      v.itens.forEach(function (l) { porChave[l.produto_id + "|" + (l.variante_id || "")] = l; });
      var avisos = (v.problemas || []).map(function (p) {
        return '<p class="alerta alerta--aviso">' + CS.esc(p) + "</p>";
      }).join("");
      corpo.innerHTML = avisos + v.itens.map(function (l) {
        return '<article class="sacola-item">' +
          (l.foto ? '<img src="' + CS.esc(l.foto) + '" alt="">' : "") +
          '<div class="sacola-item__corpo">' +
          '<p class="sacola-item__nome">' + CS.esc(l.nome) + "</p>" +
          (l.variante_nome ? '<p class="sacola-item__meta">' + CS.esc(l.variante_nome) + "</p>" : "") +
          (l.importado ? '<p class="sacola-item__meta">Importado · entrega em ' + l.prazo_entrega.min_dias + " a " + l.prazo_entrega.max_dias + " dias</p>" : "") +
          (l.atacado_aplicado ? '<p><span class="etiqueta etiqueta--ok">Preço de atacado aplicado</span></p>' : "") +
          '<p class="sacola-item__meta">' + CS.fmtBRL(l.preco_unitario) + " × " + l.quantidade + " = <strong>" + CS.fmtBRL(l.subtotal) + "</strong></p>" +
          '<div class="qtd-controle">' +
          '<button type="button" data-qtd-menos="' + CS.esc(l.produto_id) + "|" + CS.esc(l.variante_id || "") + '" aria-label="Diminuir quantidade">−</button>' +
          '<input type="number" min="1" max="99" value="' + l.quantidade + '" data-qtd="' + CS.esc(l.produto_id) + "|" + CS.esc(l.variante_id || "") + '" aria-label="Quantidade">' +
          '<button type="button" data-qtd-mais="' + CS.esc(l.produto_id) + "|" + CS.esc(l.variante_id || "") + '" aria-label="Aumentar quantidade">+</button>' +
          '<button type="button" class="btn btn--perigo btn--pequeno" data-remover="' + CS.esc(l.produto_id) + "|" + CS.esc(l.variante_id || "") + '">Remover</button>' +
          "</div></div></article>";
      }).join("");

      rodape.innerHTML =
        '<div class="cupom-linha"><input type="text" id="sacola-cupom" placeholder="Cupom de desconto" value="' + CS.esc(cupomAtual()) + '" aria-label="Cupom de desconto">' +
        '<button type="button" class="btn btn--contorno" id="sacola-aplicar-cupom">Aplicar</button></div>' +
        '<div id="sacola-cupom-erro"></div>' +
        htmlTotais(v) +
        (!v.frete_gratis && v.frete_gratis_acima ? '<p class="texto-suave">Frete grátis em compras a partir de ' + CS.fmtBRL(v.frete_gratis_acima) + ".</p>" : "") +
        (v.tem_importado ? '<p class="texto-suave">Itens importados têm frete incluso e prazo internacional (até ' + v.prazo_max_dias + " dias).</p>" : "") +
        '<a class="btn btn--grande" href="/loja/checkout">Finalizar compra</a>' +
        '<button type="button" class="btn btn--contorno btn--bloco mt-1" data-sacola-continuar>Continuar comprando</button>';

      function ligarQuantidade(seletor, delta) {
        CS.$$(seletor, corpo).forEach(function (b) {
          b.addEventListener("click", function () {
            var partes = b.getAttribute(seletor === "[data-qtd-menos]" ? "data-qtd-menos" : "data-qtd-mais").split("|");
            var atual = porChave[partes[0] + "|" + partes[1]];
            definirQuantidade(partes[0], partes[1] || null, (atual ? atual.quantidade : 1) + delta);
            renderizar();
          });
        });
      }
      ligarQuantidade("[data-qtd-menos]", -1);
      ligarQuantidade("[data-qtd-mais]", 1);
      CS.$$("[data-qtd]", corpo).forEach(function (input) {
        input.addEventListener("change", function () {
          var partes = input.getAttribute("data-qtd").split("|");
          definirQuantidade(partes[0], partes[1] || null, Number(input.value));
          renderizar();
        });
      });
      CS.$$("[data-remover]", corpo).forEach(function (b) {
        b.addEventListener("click", function () {
          var partes = b.getAttribute("data-remover").split("|");
          remover(partes[0], partes[1] || null);
          renderizar();
        });
      });
      CS.$("#sacola-aplicar-cupom").addEventListener("click", function () {
        gravarCupom(CS.$("#sacola-cupom").value.trim().toUpperCase());
        renderizar();
      });
      CS.$("[data-sacola-continuar]", rodape).addEventListener("click", fechar);
    }).catch(function (e) {
      corpo.innerHTML = CS.erroHTML(e.message, true);
      CS.ligarRetry(corpo, renderizar);
      rodape.innerHTML = '<button type="button" class="btn btn--contorno btn--bloco" data-sacola-continuar>Continuar comprando</button>';
      CS.$("[data-sacola-continuar]", rodape).addEventListener("click", fechar);
    });
  }

  function validar(cupomCodigo) {
    return CS.api("/api/loja/sacola/validar", {
      method: "POST",
      body: {
        itens: ler().map(function (i) {
          return { produto_id: i.produto_id, variante_id: i.variante_id, quantidade: i.quantidade };
        }),
        cupom_codigo: cupomCodigo !== undefined ? cupomCodigo : (cupomAtual() || null)
      }
    });
  }

  function ligarBotoesSacola() {
    CS.$$("[data-abrir-sacola]").forEach(function (b) {
      if (b.getAttribute("data-sacola-ligado")) return;
      b.setAttribute("data-sacola-ligado", "1");
      b.addEventListener("click", abrir);
    });
    atualizarContadores();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", ligarBotoesSacola);
  } else {
    ligarBotoesSacola();
  }

  window.Sacola = {
    ler: ler, adicionar: adicionar, remover: remover, limpar: limpar,
    substituir: substituir, definirQuantidade: definirQuantidade,
    abrir: abrir, fechar: fechar, estaAberta: estaAberta,
    validar: validar, cupomAtual: cupomAtual, gravarCupom: gravarCupom,
    totalItens: totalItens, ligarBotoesSacola: ligarBotoesSacola,
    htmlTotais: htmlTotais
  };
})();
