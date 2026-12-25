# Auditoria legal e de conformidade — Ensaio

Revisão técnica de referência (checklist de 38 itens, skill `auditoria-legal-saas`), em 14/12/2026.
**Não substitui a análise de um advogado.**

Contexto que muda quase tudo: o Ensaio **não tem conta, servidor, banco, cobrança nem análise de uso**.
O áudio, as faixas, os vídeos e os ajustes ficam no aparelho (IndexedDB/Cache Storage/localStorage).
Terceiros acessados pelo navegador: GitHub Pages (site), jsDelivr (motor ONNX) e Hugging Face (modelo, só em aparelhos com placa de vídeo compatível) — só dados técnicos (IP).

Resumo: 18 OK · 2 Parcial · 1 Falta · 17 Não se aplica.

| # | Item | Status | Evidência / o que falta |
|---|---|---|---|
| 1 | Política de Privacidade | OK | `privacidade.html`: dados, finalidade, base legal, terceiros, retenção, direitos, contato |
| 2 | Termos de Uso | OK | `termos.html`: uso, direitos autorais, IA, limites sem afastar o CDC, foro do consumidor |
| 3 | Consentimento de cookies | OK | Sem cookies (teste-acessibilidade.py: 0 cookies); armazenamento local só funcional |
| 4 | Formulários e LGPD | Não se aplica | Não há formulários |
| 5 | Reembolso e arrependimento | Não se aplica | Grátis, sem compra |
| 6 | Coleta mínima | OK | Nada é coletado por nós |
| 7 | Exclusão e direitos do titular | OK | Apagar música/vídeo no app; limpar dados do site; explicado na política (item 6) |
| 8 | Google Analytics / terceiros | OK | Nenhum (0 requisições de terceiros ao abrir as páginas) |
| 9 | Scripts de rastreamento | OK | Nenhum |
| 10 | Integrações de terceiros | OK | Listadas na política (item 4), com links das políticas deles |
| 11 | Auditoria de acessibilidade | OK | axe-core WCAG 2.2 AA: 0 violações (início, termos, privacidade, app; PC e celular) |
| 12 | Textos alternativos | OK | axe sem violações; ícones decorativos com aria-hidden |
| 13 | Contraste visual | OK | axe sem violações de contraste |
| 14 | Navegação por teclado | Parcial | Botões e campos nativos; atalhos no estúdio. Falta um teste manual completo só com teclado |
| 15 | Botões e links claros | OK | axe sem violações; botões com aria-label |
| 16 | Depoimentos reais | Não se aplica | Não há depoimentos |
| 17 | Promessas comprováveis | OK | Números do site medidos (ex.: espaço, BPM) |
| 18 | Direitos das imagens | OK | Ícones próprios; sem fotos de pessoas |
| 19 | Transparência no uso de IA | OK | Política (item 5) e Termos (item 5); PL 2338/2023 ainda em tramitação |
| 20 | Dados enviados ao provedor de IA | Não se aplica | IA roda no aparelho; nada é enviado |
| 21 | Segurança | OK | HTTPS (GitHub Pages); sem chaves; sem servidor próprio |
| 22 | Resposta a incidentes | Parcial | Compromisso de corrigir e avisar na política; sem plano formal (pouco risco: não guardamos dados) |
| 23 | Encarregado / canal | Falta | Canal hoje é o GitHub Issues (público). **Falta um e-mail privado** para pedidos de titulares (Res. ANPD 2/2022, art. 11; Res. 18/2024, art. 3º §3º) |
| 24 | Registro de tratamentos | Não se aplica | Não há tratamento de dados pessoais pelo responsável |
| 25 | Crianças e adolescentes | OK | Sem dados, publicidade, compras ou interação; orientação de acompanhamento (ECA Digital em vigor desde 17/03/2026) |
| 26 | PI e conteúdo gerado | OK | Termos item 3 |
| 27 | Dados do responsável | OK | Fábio, pessoa física, Belém/PA; sem CNPJ (não há venda) |
| 28 | Lei e foro | OK | Lei brasileira; foro do domicílio do usuário |
| 29 | Limite de tentativas | Não se aplica | Sem login nem funções públicas |
| 30 | XSS e injeção | OK | Textos do usuário (títulos, partes) passam por `escapar()` antes do innerHTML |
| 31 | Auditoria de dependências | Não se aplica* | Sem npm no site; ONNX Runtime com versão fixa no jsDelivr (*sem SRI: o worker importa dinamicamente) |
| 32 | Logs seguros | Não se aplica | Sem servidor nem logs próprios |
| 33 | Monitoramento | Não se aplica | Sem servidor |
| 34 | Testes de segurança | OK | Testes no navegador a cada mudança (ver CLAUDE.md) |
| 35 | Revisão de código | Não se aplica* | Publicação direta autorizada pelo Fabio após testes |
| 36 | Privilégios mínimos | Não se aplica* | Repositório pessoal; recomendado 2FA no GitHub |
| 37 | Backup testado | Não se aplica | Não guardamos dados; o código está no GitHub |
| 38 | Licenças de uso | OK | Demucs (MIT), ONNX Runtime (MIT), vozes Piper (CC0) — listadas nos Termos e em audio/guia/CREDITOS.txt |

\* Não se aplica no formato do checklist (pensado para SaaS com servidor), com a observação ao lado.
