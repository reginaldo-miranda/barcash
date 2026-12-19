// primeiro server funcionando

/*import express from "express";
import cors from "cors";

const app = express();
app.use(cors({
  origin: ['http://localhost:8081', 'http://192.168.0.176:8081', 'http://localhost:4000', 'http://192.168.0.176:4000'],
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With']
}));
app.use(express.json());

// Rota raiz
app.get("/", (req, res) => {
  res.send("Servidor Express está rodando 🚀");
});

// Rota de teste
app.get("/api/hello", (req, res) => {
  res.json({ message: "API funcionando 🚀" });
});


const PORT = 4000; // usei 4000 só pra garantir que não tem conflito
app.listen(PORT, () => {
  console.log(`✅ API rodando em: http://localhost:${PORT}`);
});
*/

import dotenv from "dotenv";
dotenv.config();

process.on('uncaughtException', (err) => {
  console.error('⚠️ [Process] Exceção não tratada capturada:', err.message);
});
process.on('unhandledRejection', (reason) => {
  console.error('⚠️ [Process] Promessa rejeitada não tratada capturada:', reason?.message || reason);
});

import express from "express";
import cors from "cors";
import os from "os";
// dotenv loaded at top
import jwt from "jsonwebtoken";
import authRoutes from "./routes/auth.js";
import companyRoutes from "./routes/company.js";
import publicRoutes from "./routes/public.js";

// ... (existing imports)


import customerRoutes from "./routes/customer.js";
import productRoutes from "./routes/product.js";
import productGroupRoutes from "./routes/productGroup.js";
import employeeRoutes from "./routes/employee.js";
import saleRoutes from "./routes/sale.js";
import mesaRoutes from "./routes/mesa.js";
import userRoutes from "./routes/user.js";
import tipoRoutes from "./routes/tipo.js";
import unidadeMedidaRoutes from "./routes/unidadeMedida.js";
import categoriaRoutes from "./routes/categoria.js";
import caixaRoutes from "./routes/caixa.js";
import setorImpressaoRoutes from "./routes/setorImpressao.js";
import setorImpressaoQueueRoutes from "./routes/setorImpressaoQueue.js";
import setoresRoutes from "./routes/setores.js";
import printerRoutes from "./routes/printer.js";
import variationTypeRoutes from "./routes/variationType.js";
import nfceRoutes from "./routes/nfce.js";
import nfeRoutes from "./routes/nfe.js";
import licenseRoutes from "./routes/license.js";
import keyGuardService from "./services/KeyGuardService.js";
import systemRoutes from "./routes/system.js";
import idleTimeConfigRoutes from "./routes/idleTimeConfig.js";
import roleRoutes from "./routes/roles.js";
import configRoutes from "./routes/config.js";
import stockRoutes from "./routes/stock.js";
import voiceRoutes from "./routes/voice.js";
import { stopTunnel } from "./services/TunnelService.js";

// dotenv configured at top

const app = express();
app.use(cors());
app.use(express.json());

// --- SERVIR FRONTEND (Site) ---
import path from "path";
import { fileURLToPath } from "url";
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Serve arquivos estáticos da pasta 'public' (onde fica o build do site)
app.use(express.static(path.join(__dirname, "public")));

// Serve uploads estáticos de produtos e mídias
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// --- FIM CONFIG SITE ---

// Rota de saúde pública para teste de conexão
// Endpoint para controle de API (usado pelo mobile)
app.get('/dev/start-api', (req, res) => {
  res.json({ ok: true, message: 'API já está rodando' });
});

app.get('/api/health', async (req, res) => {
  // Determina alvo do banco (local vs railway) com base nas variáveis atuais
  const dbTarget = process.env.DB_TARGET || (process.env.DATABASE_URL && process.env.DATABASE_URL.includes('localhost') ? 'local' : 'railway');

  // Extrai informações seguras do DATABASE_URL sem expor credenciais
  const getDbInfo = () => {
    try {
      const urlStr = process.env.DATABASE_URL || '';
      const u = new URL(urlStr);
      const provider = (u.protocol || '').replace(':', '') || 'unknown';
      const host = u.hostname || '';
      const port = u.port || '';
      const database = (u.pathname || '').replace(/^\//, '') || '';
      const info = { provider, host };
      if (port) info.port = port;
      if (database) info.database = database;
      return info;
    } catch {
      return { provider: 'unknown' };
    }
  };

  // Detecta o IP local da LAN dinamicamente
  let lanIp = null;

  // Tenta ler IP Fixo configurado no banco
  try {
    const ipFixoSetting = await prisma.appSetting.findUnique({ where: { key: 'cardapio_ip_fixo' } });
    if (ipFixoSetting && ipFixoSetting.value && ipFixoSetting.value.trim() !== '') {
      lanIp = ipFixoSetting.value.trim();
    }
  } catch (e) {
    // Silencia erros caso a tabela ainda não exista ou esteja inacessível
    console.log('Erro ao ler cardapio_ip_fixo em health:', e.message);
  }

  // Se não houver IP Fixo configurado no banco, prossegue com a detecção dinâmica das interfaces
  if (!lanIp) {
    try {
      const interfaces = os.networkInterfaces();
      const candidates = [];
      for (const name of Object.keys(interfaces)) {
        const lowerName = name.toLowerCase();
        // Ignorar adaptadores virtuais de virtualização para não pegar IPs de loopback virtual (ex: VMware, VirtualBox, WSL)
        if (lowerName.includes('vmware') || 
            lowerName.includes('vmnet') || 
            lowerName.includes('virtualbox') || 
            lowerName.includes('vbox') || 
            lowerName.includes('wsl') || 
            lowerName.includes('docker') || 
            lowerName.includes('vethernet') || 
            lowerName.includes('host-only') ||
            lowerName.includes('virtual adapter')) {
          continue;
        }
        
        for (const iface of interfaces[name]) {
          if (iface.family === 'IPv4' && !iface.internal) {
            candidates.push(iface.address);
          }
        }
      }

      // Prioridade 1: Rede local comum Wi-Fi/Ethernet (192.168.x.x)
      lanIp = candidates.find(ip => ip.startsWith('192.168.'));
      // Prioridade 2: Rede corporativa / roteador classe A (10.x.x.x)
      if (!lanIp) lanIp = candidates.find(ip => ip.startsWith('10.'));
      // Prioridade 3: Qualquer outro IP válido que não seja 172. (Hyper-V/WSL) nem 169.254. (APIPA)
      if (!lanIp) lanIp = candidates.find(ip => !ip.startsWith('172.') && !ip.startsWith('169.254.'));
    } catch (e) {
      console.error('Erro ao detectar interfaces de rede:', e);
    }
  }

  const db = getDbInfo();
  res.json({ ok: true, status: 'healthy', timestamp: Date.now(), dbTarget, db, lanIp });
});

// DESABILITADO - Sempre usar base local
// Novo endpoint: alternar alvo do banco (local/railway) dinamicamente
import prisma, { switchDbTarget, getProductsForTarget, getSchemaSummaryForTarget } from "./lib/prisma.js";
import { getSaleUpdates, onSaleUpdate } from "./lib/events.js";
import { runDbBootstrap } from "./lib/dbBootstrap.js";
app.post('/api/admin/db-target', async (req, res) => {
  try {
    const { target } = req.body || {};
    const next = String(target || '').toLowerCase() === 'railway' ? 'railway' : 'local';
    const result = await switchDbTarget(next);
    if (!result.ok) {
      return res.status(500).json({ ok: false, message: 'Falha ao alternar DB_TARGET' });
    }
    return res.json({ ok: true, target: result.target });
  } catch (err) {
    console.error('Erro ao alternar DB_TARGET:', err);
    return res.status(500).json({ ok: false, message: 'Erro interno' });
  }
});

app.get('/api/admin/compare/products', async (req, res) => {
  try {
    // USAR APENAS BASE LOCAL
    const local = await getProductsForTarget('local');
    const pick = (arr) => arr.map((p) => p.nome).slice(0, 10);
    res.json({
      ok: true,
      local: { count: local.length, sample: pick(local) },
      railway: { count: 0, sample: [] } // Base railway desabilitada
    });
  } catch (e) {
    res.status(500).json({ ok: false });
  }
});

app.get('/api/admin/schema/diff', async (req, res) => {
  try {
    // USAR APENAS BASE LOCAL - Railway desabilitada
    const local = await getSchemaSummaryForTarget('local');
    res.json({ ok: true, diff: {} }); // Sem diferenças, apenas local
  } catch (e) {
    console.error(e);
    res.status(500).json({ ok: false });
  }
});

// Endpoint para correções rápidas de schema (uso interno em LAN)
app.post('/api/admin/schema/fix', async (req, res) => {
  try {
    // Garantir SaleItem.status como VARCHAR(20)
    await prisma.$executeRawUnsafe(
      "ALTER TABLE `SaleItem` MODIFY COLUMN `status` VARCHAR(20) NOT NULL DEFAULT 'pendente';"
    );

    // Garantir Product.temVariacao
    try {
      const cols = await prisma.$queryRawUnsafe("SHOW COLUMNS FROM `Product` LIKE 'temVariacao'");
      const exists = Array.isArray(cols) && cols.length > 0;
      if (!exists) {
        await prisma.$executeRawUnsafe("ALTER TABLE `Product` ADD COLUMN `temVariacao` TINYINT(1) NOT NULL DEFAULT 0");
      }
    } catch {}

    // Garantir tabela VariationType
    await prisma.$executeRawUnsafe(
      "CREATE TABLE IF NOT EXISTS `VariationType` (\n        `id` INTEGER NOT NULL AUTO_INCREMENT,\n        `nome` VARCHAR(191) NOT NULL,\n        `maxOpcoes` INTEGER NOT NULL DEFAULT 1,\n        `categoriasIds` JSON NULL,\n        `regraPreco` ENUM('mais_caro','media','fixo') NOT NULL DEFAULT 'mais_caro',\n        `precoFixo` DECIMAL(10,2) NULL,\n        `ativo` TINYINT(1) NOT NULL DEFAULT 1,\n        `dataInclusao` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n        UNIQUE INDEX `VariationType_nome_key`(`nome`),\n        PRIMARY KEY (`id`)\n      ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
    );

    // Garantir colunas de variação em SaleItem
    try {
      const c1 = await prisma.$queryRawUnsafe("SHOW COLUMNS FROM `SaleItem` LIKE 'variacaoTipo'");
      if (!Array.isArray(c1) || c1.length === 0) {
        await prisma.$executeRawUnsafe("ALTER TABLE `SaleItem` ADD COLUMN `variacaoTipo` VARCHAR(50) NULL");
      }
    } catch {}
    try {
      const c2 = await prisma.$queryRawUnsafe("SHOW COLUMNS FROM `SaleItem` LIKE 'variacaoOpcoes'");
      if (!Array.isArray(c2) || c2.length === 0) {
        await prisma.$executeRawUnsafe("ALTER TABLE `SaleItem` ADD COLUMN `variacaoOpcoes` JSON NULL");
      }
    } catch {}
    try {
      const c3 = await prisma.$queryRawUnsafe("SHOW COLUMNS FROM `SaleItem` LIKE 'variacaoRegraPreco'");
      if (!Array.isArray(c3) || c3.length === 0) {
        await prisma.$executeRawUnsafe("ALTER TABLE `SaleItem` ADD COLUMN `variacaoRegraPreco` ENUM('mais_caro','media','fixo') NULL");
      }
    } catch {}

    return res.json({ ok: true, message: 'Schema corrigido: Product.temVariacao + SaleItem.* + VariationType' });
  } catch (e) {
    console.error('Erro corrigindo schema:', e?.message || e);
    return res.status(500).json({ ok: false, error: String(e?.message || e) });
  }
});

app.get('/api/sale/updates', (req, res) => {
  try {
    const since = req.query.since || 0;
    const updates = getSaleUpdates(since);
    res.json({ ok: true, now: Date.now(), updates });
  } catch (e) {
    res.status(500).json({ ok: false });
  }
});

const sseClients = [];
app.get('/api/sale/stream', (req, res) => {
  try {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders && res.flushHeaders();
    res.write(`retry: 1000\n\n`);
    sseClients.push(res);
    const unsubscribe = onSaleUpdate((payload) => {
      try {
        const msg = { type: 'sale:update', payload };
        res.write(`data: ${JSON.stringify(msg)}\n\n`);
        console.log('[SSE] sale:update enviado para cliente');
      } catch {}
    });
    req.on('close', () => {
      unsubscribe && unsubscribe();
      const idx = sseClients.indexOf(res);
      if (idx >= 0) sseClients.splice(idx, 1);
      try { res.end(); } catch {}
    });
  } catch {
    res.status(500).end();
  }
});

// Middleware de autenticação JWT para proteger todas as rotas (exceto /api/auth)
const authenticate = (req, res, next) => {
  if (req.method === "OPTIONS") return next();
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({ message: "Token ausente" });
  }
  const token = authHeader.substring(7);
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET || "thunder");
    req.user = decoded;
    return next();
  } catch (err) {
    return res.status(401).json({ message: "Token inválido" });
  }
};

// Middleware condicional de licença KeyGuard (no-op se KEYGUARD_API_URL não estiver configurada)
const requireLicense = async (req, res, next) => {
  if (req.method === "OPTIONS") return next();
  try {
    const check = await keyGuardService.verifyCurrentLicense({ triggerBackgroundHeartbeat: true });
    if (!check.enforced || check.valid) return next();
    return res.status(402).json({
      ok: false,
      code: "LICENSE_REQUIRED",
      message: check.error || "Licença do sistema inválida ou não ativada.",
      hardwareId: check.hardwareId
    });
  } catch {
    return next();
  }
};

// Rotas
app.use("/api/public", publicRoutes); // rotas públicas de autoatendimento/cardápio
app.use("/api/auth", authRoutes); // rotas públicas
app.use("/api/license", licenseRoutes); // ativação/status KeyGuard (sempre acessível)
app.use("/api/customer", authenticate, requireLicense, customerRoutes);
app.use("/api/company", authenticate, companyRoutes); // Nova rota de empresa
app.use("/api/product", authenticate, requireLicense, productRoutes);
app.use("/api/variation-type", authenticate, variationTypeRoutes);
app.use("/api/product-group", authenticate, productGroupRoutes);
app.use("/api/employee", employeeRoutes); // REMOVIDO AUTHENTICATE TEMPORARIAMENTE PARA DEBUG DE LISTAGEM
app.use("/api/sale", authenticate, requireLicense, saleRoutes);
app.use("/api/mesa", authenticate, requireLicense, mesaRoutes);
app.use("/api/user", authenticate, userRoutes);
app.use("/api/tipo", authenticate, tipoRoutes);
app.use("/api/unidade-medida", authenticate, unidadeMedidaRoutes);
app.use("/api/categoria", authenticate, categoriaRoutes);
app.use("/api/caixa", authenticate, requireLicense, caixaRoutes);
app.use("/api/setor-impressao", authenticate, setorImpressaoRoutes);
app.use("/api/setor-impressao-queue", authenticate, setorImpressaoQueueRoutes);
app.use("/api/setores", authenticate, setoresRoutes);
app.use("/api/printer", authenticate, printerRoutes);
app.use("/api/nfce", requireLicense, nfceRoutes);
app.use("/api/nfe", requireLicense, nfeRoutes);
app.use("/api/system", systemRoutes); // Public for setup
app.use("/api/idle-time-config", authenticate, idleTimeConfigRoutes);
app.use("/api/roles", authenticate, roleRoutes); 
app.use("/api/config", authenticate, configRoutes); // FIM ROTAS API
app.use("/api/stock", authenticate, stockRoutes);
app.use("/api/voice", authenticate, voiceRoutes);

// Tratamento de 404 para rotas da API que não existem
app.all('/api/*', (req, res) => {
  res.status(404).json({ ok: false, message: 'Rota API não encontrada' });
});

// Para qualquer outra rota (que não seja API nem arquivo estático), servir o index.html (SPA)
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

const PORT = process.env.PORT || 4000;
app.listen(PORT, '0.0.0.0', () => console.log(`✅ API rodando em: http://0.0.0.0:${PORT}`));

// Conexão única com Prisma após iniciar servidor
const dbTarget = 'local';
prisma.$connect()
  .then(async () => {
    console.log(`✅ Conectado ao MySQL (${dbTarget})`);

    // Verificar e criar tabelas automaticamente no startup
    try {
      await runDbBootstrap(prisma);
    } catch (e) {
      console.error('❌ [dbBootstrap] Erro inesperado durante o bootstrap:', e?.message || e);
    }

    // Iniciar job de contingência NFC-e
    try {
      const { iniciarContingenciaJob } = await import('./services/ContingenciaJobService.js');
      iniciarContingenciaJob();
    } catch (e) {
      console.warn('⚠️ Job de contingência não iniciado:', e?.message || e);
    }
  })
  .catch(err => console.error("❌ Erro ao conectar MySQL:", err));

// WebSocket server para eventos em tempo real (LAN, sem localhost)
(async () => {
  try {
    const { WebSocketServer } = await import('ws');
    const WS_PORT = process.env.WS_PORT || 4001;
    const wss = new WebSocketServer({ port: WS_PORT, host: '0.0.0.0' });
    const sockets = new Set();
    wss.on('connection', (ws) => {
      sockets.add(ws);
      ws.on('close', () => sockets.delete(ws));
    });
    onSaleUpdate((payload) => {
      try {
        const msg = JSON.stringify({ type: 'sale:update', payload });
        sockets.forEach((ws) => { try { ws.send(msg); } catch {} });
      } catch {}
    });
    console.log(`🔌 WebSocket ativo em ws://0.0.0.0:${WS_PORT}`);
  } catch (e) {
    console.warn('WS desativado:', e?.message || e);
  }
})();

// Tratamento de encerramento gracioso
const gracefulShutdown = async () => {
  console.log('\n🛑 Encerrando servidor...');
  try {
    stopTunnel();
  } catch {}
  try {
    await prisma.$disconnect();
    console.log('✅ Conexão com o Banco de Dados fechada.');
  } catch (err) {
    console.error('Erro ao fechar conexão com o banco:', err);
  }
  process.exit(0);
};

app.post('/api/shutdown', (req, res) => {
  res.json({ ok: true, message: 'A API foi finalizada com sucesso.' });
  setTimeout(() => gracefulShutdown(), 1000);
});

process.on('SIGINT', gracefulShutdown);
process.on('SIGTERM', gracefulShutdown);
