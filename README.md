# millenium-planilha

App separado do CRM Chamô, só da Millenium (Easypanel: projeto `millenium-planilha`, serviço `app`).

- A cada `SYNC_MINUTOS`: copia as vendas da Tenfront para a aba `PLANILHA_ABA` (uma linha por venda).
- Em seguida faz a **baixa do estoque** na aba `ESTOQUE_ABA` (planilha ESTOQUE 2.0): aparelho vendido = células do
  bloco do modelo limpas naquela linha. Escolhe a linha pelo IMEI (coluna IMEI logo depois de OBSERVAÇÕES), senão por
  modelo + GB + cor + bateria, reserva (D/V) de quem vendeu ou a única livre; na dúvida anota CONFERIR.
  Tudo fica na aba `ESTOQUE_REGISTRO` (também é a memória do app).
- Conector MCP em `POST /mcp` (Bearer de `MCP_CHAVES`): situacao, listar_vendas, sincronizar_agora, baixas_do_estoque.

Variáveis: TENFRONT_CHAVE, TENFRONT_CABECALHO, PLANILHA_ID, PLANILHA_ABA, GOOGLE_CONTA_SERVICO, MCP_CHAVES,
SYNC_MINUTOS, SYNC_DIAS, ESTOQUE_MODO (desligado | simular | baixar), ESTOQUE_ABA, ESTOQUE_REGISTRO, ESTOQUE_DESDE (ISO).

Testes: `npm test`.
