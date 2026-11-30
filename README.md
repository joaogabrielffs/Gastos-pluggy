# Gastos · Open Finance da Laura (Meu Pluggy → Claude)

Conector do Claude, **somente leitura**, que lê as contas e os cartões da Laura pelo **Meu Pluggy** (Open Finance) e entrega ao app **Gastos Mensais**. Ele fica hospedado de graça na **Vercel**, na conta da própria Laura. Assim só ela tem as chaves. O João vê só as categorias dos gastos dela no app, nunca os detalhes.

Ferramentas que o Claude passa a ter (mesmos nomes e formato do conector Meu Assessor):

| Ferramenta | O que faz |
|---|---|
| `transacoes` | Transações de contas e cartões num período (`data_inicio`, `data_fim` em DD/MM/AAAA, `limite` até 500) |
| `saldos_e_contas` | Contas correntes e poupança, com saldo |
| `cartoes_e_faturas` | Cartões, com limite, datas e faturas fechadas |
| `status_conexoes` | Bancos ligados e data da última atualização |

Para entrar, o Claude pede uma **senha** que só a Laura sabe. Ninguém sem a senha lê nada.

---

## Passo a passo da Laura (uns 30 minutos, uma vez só)

### 1. Meu Pluggy: ligar os bancos

1. Entre em **https://meu.pluggy.ai** e crie uma conta com o seu e-mail.
2. Ele vai pedir um **app autenticador** (código de 6 números). Instale o **Google Authenticator** ou o **Microsoft Authenticator** no celular, que são grátis, e leia o QR code que aparece.
3. Toque em **Conectar conta**, escolha o banco e autorize no app do banco. Repita para cada banco e cartão. O plano grátis aceita até **5 bancos**.

### 2. Pluggy Dashboard: pegar as chaves

1. Entre em **https://dashboard.pluggy.ai** e crie uma conta, de preferência com o **mesmo e-mail**. Se aparecer um aviso de "trial de 15 dias", ignore. Ele não atrapalha o uso pessoal.
2. Crie uma **Aplicação** (qualquer nome, por exemplo "gastos"). Uma só serve para todos os bancos.
3. Na aplicação, copie o **Client ID** e o **Client Secret** e guarde num lugar seguro.
4. Ainda no Dashboard, abra **Demo → Connect Account** (ou "Conectar"), escolha o conector **MeuPluggy** (não escolha o banco direto) e entre com a conta do Meu Pluggy do passo 1.
5. Em **Connected Items** (ou na lista de conexões da aplicação), copie o **Item ID** de cada banco. É um código no formato `xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx`.

### 3. Vercel: colocar o conector no ar

1. Crie uma conta grátis em **https://vercel.com/signup** (plano **Hobby**). O jeito mais fácil é entrar com uma conta do GitHub.
2. Clique neste botão:

   [![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fjoaogabrielffs%2Fgastos-pluggy&project-name=gastos-laura&repository-name=gastos-laura&env=PLUGGY_CLIENT_ID,PLUGGY_CLIENT_SECRET,PLUGGY_ITEM_IDS,ACESSO_SENHA,TOKEN_SECRET&envDescription=Chaves%20da%20Pluggy%2C%20senha%20de%20acesso%20e%20segredo%20dos%20tokens&envLink=https%3A%2F%2Fgithub.com%2Fjoaogabrielffs%2Fgastos-pluggy%23vari%C3%A1veis-de-ambiente)

   O botão funciona com o repositório público. Se ele estiver privado, o João adiciona você como colaboradora no GitHub, e você usa **Add New → Project → Import** na Vercel.
3. Preencha as variáveis de ambiente (tabela abaixo) e clique em **Deploy**.
4. Quando terminar, a Vercel mostra o endereço, algo como `https://gastos-laura.vercel.app`. Abra esse endereço no navegador. Se aparecer `{"ok":true,...}`, está no ar.

#### Variáveis de ambiente

| Nome | O que colocar |
|---|---|
| `PLUGGY_CLIENT_ID` | Client ID do passo 2 |
| `PLUGGY_CLIENT_SECRET` | Client Secret do passo 2 |
| `PLUGGY_ITEM_IDS` | Os Item IDs do passo 2, separados por vírgula |
| `ACESSO_SENHA` | Uma senha **sua**, com no mínimo 12 caracteres. Se for mais curta, o conector não deixa ninguém entrar. |
| `TOKEN_SECRET` | Um texto aleatório e longo, com 32 caracteres ou mais. Pode digitar qualquer coisa comprida, porque ninguém precisa lembrar. |

Para mudar alguma coisa depois, vá na Vercel em **Project → Settings → Environment Variables**, altere o valor e depois use **Deployments → ⋯ → Redeploy**. Se trocar a `ACESSO_SENHA`, todos os acessos antigos param de valer e o Claude pede a senha nova.

Se ligar um banco novo no Meu Pluggy, faça o passo 2.4 de novo para esse banco e acrescente o Item ID em `PLUGGY_ITEM_IDS`.

### 4. Claude: adicionar o conector

1. No Claude, abra **Configurações → Conectores → Adicionar conector personalizado** (*Add custom connector*).
2. Nome: `Open Finance Laura`. URL: o endereço da Vercel com `/mcp` no fim, por exemplo `https://gastos-laura.vercel.app/mcp`.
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

- As chaves ficam só nas variáveis de ambiente da Vercel da Laura, nunca no código nem no GitHub.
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
