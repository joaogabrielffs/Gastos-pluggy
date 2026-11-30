# Gastos · Open Finance da Laura (Meu Pluggy → Claude)

Conector do Claude, **somente leitura**, que lê as contas e os cartões da Laura pelo **Meu Pluggy** (Open Finance) e entrega ao app **Gastos Mensais**. Ele fica hospedado de graça na **Vercel** do João. No app, o João vê só as categorias dos gastos da Laura, nunca os detalhes.

Ferramentas que o Claude passa a ter (mesmos nomes e formato do conector Meu Assessor):

| Ferramenta | O que faz |
|---|---|
| `transacoes` | Transações de contas e cartões num período (`data_inicio`, `data_fim` em DD/MM/AAAA, `limite` até 500) |
| `saldos_e_contas` | Contas correntes e poupança, com saldo |
| `cartoes_e_faturas` | Cartões, com limite, datas e faturas fechadas |
| `status_conexoes` | Bancos ligados e data da última atualização |

Para entrar, o Claude pede uma **senha**. Sem ela, ninguém lê nada.

---

## Passo a passo (uns 30 minutos, uma vez só)

Os passos 1, 2 e 4 são da Laura. O passo 3 é do João.

### 1. Meu Pluggy (Laura): ligar os bancos

1. Entre em **https://meu.pluggy.ai** e crie uma conta com o seu e-mail.
2. Ele vai pedir um **app autenticador** (código de 6 números). Instale o **Google Authenticator** ou o **Microsoft Authenticator** no celular, que são grátis, e leia o QR code que aparece.
3. Toque em **Conectar conta**, escolha o banco e autorize no app do banco. Repita para cada banco e cartão. O plano grátis aceita até **5 bancos**.

### 2. Pluggy Dashboard (Laura): pegar as chaves

1. Entre em **https://dashboard.pluggy.ai** e crie uma conta, de preferência com o **mesmo e-mail**. Se aparecer um aviso de "trial de 15 dias", ignore. Ele não atrapalha o uso pessoal.
2. Crie uma **Aplicação** (qualquer nome, por exemplo "gastos"). Uma só serve para todos os bancos.
3. Na aplicação, copie o **Client ID** e o **Client Secret** e guarde num lugar seguro.
4. Ainda no Dashboard, abra **Demo → Connect Account** (ou "Conectar"), escolha o conector **MeuPluggy** (não escolha o banco direto) e entre com a conta do Meu Pluggy do passo 1.
5. Em **Connected Items** (ou na lista de conexões da aplicação), copie o **Item ID** de cada banco. É um código no formato `xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx`.

### 3. Vercel (João): colocar o conector no ar

A Laura passa ao João, por um canal seguro como uma mensagem que some ou pessoalmente, o **Client ID**, o **Client Secret**, os **Item IDs** e a **senha** que ela escolheu para o conector. O João faz o resto na Vercel dele:

1. Na Vercel, clique em **Add New → Project** e importe o repositório `joaogabrielffs/gastos-pluggy`. Se ele não aparecer na lista, clique em **Adjust GitHub App Permissions** e libere esse repositório.
2. Dê um nome ao projeto, por exemplo `gastos-laura`. Deixe o *Framework Preset* em **Other** e não mexa nos comandos de build.
3. Abra **Environment Variables**, preencha a tabela abaixo e clique em **Deploy**.
4. Quando terminar, a Vercel mostra o endereço, algo como `https://gastos-laura.vercel.app`. Abra esse endereço no navegador. Se aparecer `{"ok":true,...}`, está no ar. Mande esse endereço para a Laura.

#### Variáveis de ambiente

| Nome | O que colocar |
|---|---|
| `PLUGGY_CLIENT_ID` | Client ID da Laura (passo 2) |
| `PLUGGY_CLIENT_SECRET` | Client Secret da Laura (passo 2) |
| `PLUGGY_ITEM_IDS` | Os Item IDs da Laura (passo 2), separados por vírgula |
| `ACESSO_SENHA` | A senha que a Laura escolheu, com no mínimo 12 caracteres. Se for mais curta, o conector não deixa ninguém entrar. |
| `TOKEN_SECRET` | Um texto aleatório e longo, com 32 caracteres ou mais. Ninguém precisa lembrar dele. |

Para mudar alguma coisa depois, vá em **Project → Settings → Environment Variables**, altere o valor e depois use **Deployments → ⋯ → Redeploy**. Se trocar a `ACESSO_SENHA`, todos os acessos antigos param de valer e o Claude pede a senha nova.

Se a Laura ligar um banco novo no Meu Pluggy, ela refaz o passo 2.4 para esse banco e manda o Item ID novo para o João acrescentar em `PLUGGY_ITEM_IDS`.

> O João tem acesso às chaves e poderia ler os dados da Laura direto na Pluggy. Os dois combinaram que tudo bem. No app, ele continua vendo só as categorias dela.

### 4. Claude (Laura): adicionar o conector

1. No Claude, abra **Configurações → Conectores → Adicionar conector personalizado** (*Add custom connector*).
2. Nome: `Open Finance Laura`. URL: o endereço que o João mandou, com `/mcp` no fim, por exemplo `https://gastos-laura.vercel.app/mcp`.
3. Clique em **Conectar**. Abre uma página pedindo a **senha** (`ACESSO_SENHA`). Digite e toque em **Permitir acesso**.
4. Para testar, pergunte ao Claude: *"use o Open Finance Laura e me mostre as transações desta semana"*.

O plano grátis do Claude permite **um** conector personalizado, e este seria o seu.

### 5. App Gastos Mensais

Quando o app for ajustado para reconhecer este conector, ainda pendente, a Laura abre o app e usa **⋮ → Sincronizar**. O app usa o conector de quem está usando, então ela puxa só os dados dela.

---

## Limites que é bom saber

- O Meu Pluggy atualiza os dados mais ou menos **uma vez por dia**.
- A Pluggy só mostra **faturas já fechadas**. As compras do mês corrente aparecem em `transacoes`.
- O plano grátis do Meu Pluggy é para **uso pessoal**, com até 5 bancos **da mesma titular**. Por isso as contas são da Laura e o João não liga os bancos dele aqui.
- A Vercel Hobby é grátis para uso pessoal e sobra para isto, que são poucas chamadas por mês.

## Segurança

- As chaves ficam só nas variáveis de ambiente da Vercel, nunca no código nem no GitHub.
- O acesso é por OAuth 2.1 com PKCE. Só os endereços de retorno do Claude (`claude.ai` / `claude.com`) são aceitos, e o login exige a senha. Cada tentativa errada espera 1,5 segundo.
- O token de acesso dura 1 hora e a renovação dura 30 dias. Trocar a senha derruba todos.
- O conector só **lê**. Não existe nenhuma função de pagamento, Pix ou transferência.

## Para quem for mexer no código

```bash
npm test   # testa OAuth e ferramentas contra uma Pluggy de mentira (Node 20+, sem dependências)
```

- `api/index.js`: única função da Vercel (rotas OAuth e MCP em Streamable HTTP, sem estado, respostas JSON).
- `lib/oauth.js`: tokens assinados com HMAC, sem banco de dados.
- `lib/pluggy.js`: cliente da API Pluggy (`/auth`, `/items`, `/accounts`, `/v2/transactions` com fallback para `/transactions`, `/bills`).
- `lib/ferramentas.js`: ferramentas MCP no formato do Meu Assessor.
- `vercel.json`: manda todas as rotas para `api/index.js`.
