#!/usr/bin/env node
/**
 * mcp-server/index.js
 * Multi-Transport MCP Server untuk BendaharaApp (Stdio + Streamable HTTP + SSE + OpenAI REST Bridge)
 *
 * Cara menjalankan:
 *   node index.js --http     (Mode server HTTP/SSE untuk Hermes AI di server)
 *   node index.js --stdio    (Mode Stdio untuk client MCP lokal)
 */

const fs = require('fs')
const http = require('http')
const crypto = require('crypto')
const readline = require('readline')
const { URL } = require('url')
const {
  SERVER_NAME,
  SERVER_VERSION,
  MCP_TOOLS,
  executeMcpTool,
  handleJsonRpcRequest
} = require('./core')

// ─── CLI & Env Configuration ──────────────────────────────────────────────────

const args = process.argv.slice(2)
let transportMode = (process.env.MCP_TRANSPORT || 'stdio').toLowerCase()
if (args.includes('--http')) transportMode = 'http'
if (args.includes('--stdio')) transportMode = 'stdio'

const PORT = Number(process.env.MCP_PORT || 3100)
const HOST = process.env.MCP_HOST || '0.0.0.0'
const API_KEY = (process.env.MCP_API_KEY || '').trim()

// ─── Stdio Transport ──────────────────────────────────────────────────────────

function startStdioServer() {
  console.error(`[${SERVER_NAME}] Starting in STDIO mode (Read, Audit, Export & Input)...`)

  const rl = readline.createInterface({
    input: process.stdin,
    crlfDelay: Infinity
  })

  rl.on('line', async (line) => {
    const trimmed = line.trim()
    if (!trimmed) return

    let reqPayload
    try {
      reqPayload = JSON.parse(trimmed)
    } catch (parseErr) {
      const errResp = {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32700, message: `Parse error: ${parseErr.message}` }
      }
      process.stdout.write(JSON.stringify(errResp) + '\n')
      return
    }

    if (Array.isArray(reqPayload)) {
      const responses = (await Promise.all(reqPayload.map(r => handleJsonRpcRequest(r)))).filter(Boolean)
      if (responses.length > 0) {
        process.stdout.write(JSON.stringify(responses) + '\n')
      }
    } else {
      const response = await handleJsonRpcRequest(reqPayload)
      if (response) {
        process.stdout.write(JSON.stringify(response) + '\n')
      }
    }
  })

  rl.on('close', () => {
    process.exit(0)
  })
}

// ─── HTTP / SSE / Streamable HTTP / REST Bridge Transport ─────────────────────

function setCorsHeaders(res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, x-api-key, mcp-session-id, Accept')
  res.setHeader('Access-Control-Expose-Headers', 'mcp-session-id')
}

function isAuthorized(req, urlObj) {
  if (!API_KEY) return true
  const authHeader = req.headers['authorization'] || ''
  const xApiKey = req.headers['x-api-key'] || ''
  const queryKey = urlObj.searchParams.get('api_key') || ''

  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : ''
  return bearerToken === API_KEY || xApiKey === API_KEY || queryKey === API_KEY
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = ''
    req.on('data', chunk => {
      raw += chunk.toString('utf-8')
      if (raw.length > 5 * 1024 * 1024) {
        reject(new Error('Payload terlalu besar (maks 5MB).'))
      }
    })
    req.on('end', () => {
      if (!raw.trim()) return resolve({})
      try {
        resolve(JSON.parse(raw))
      } catch (err) {
        reject(new Error(`Invalid JSON body: ${err.message}`))
      }
    })
    req.on('error', reject)
  })
}

function sendJson(res, statusCode, body) {
  const json = JSON.stringify(body)
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8'
  })
  res.end(json)
}

function startHttpServer() {
  const sseSessions = new Map() // sessionId -> { res, heartbeat }

  const server = http.createServer(async (req, res) => {
    setCorsHeaders(res)

    if (req.method === 'OPTIONS') {
      res.writeHead(204)
      return res.end()
    }

    const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`)
    const pathname = urlObj.pathname

    // Health check (always accessible for Docker/PM2 probes)
    if (req.method === 'GET' && (pathname === '/health' || pathname === '/')) {
      return sendJson(res, 200, {
        status: 'ok',
        server: SERVER_NAME,
        version: SERVER_VERSION,
        mode: 'READ_WRITE_AUDIT_EXPORT',
        transports: [
          'streamable-http (/mcp)',
          'sse (/sse + /messages)',
          'rest-openai (/tools + /tools/call)',
          'report-download (/reports/download)'
        ],
        tools_count: MCP_TOOLS.length,
        auth_required: Boolean(API_KEY)
      })
    }

    if (!isAuthorized(req, urlObj)) {
      return sendJson(res, 401, {
        error: 'Unauthorized. Sertakan header Authorization: Bearer <MCP_API_KEY> atau x-api-key.'
      })
    }

    try {
      // 1. MCP Streamable HTTP Endpoint (/mcp)
      if (pathname === '/mcp') {
        if (req.method === 'DELETE') {
          const sid = req.headers['mcp-session-id']
          if (sid && sseSessions.has(sid)) {
            const s = sseSessions.get(sid)
            clearInterval(s.heartbeat)
            sseSessions.delete(sid)
          }
          res.writeHead(204)
          return res.end()
        }

        if (req.method === 'GET') {
          // Optional SSE stream over /mcp per Streamable HTTP spec
          const accept = req.headers['accept'] || ''
          if (accept.includes('text/event-stream')) {
            res.writeHead(200, {
              'Content-Type': 'text/event-stream',
              'Cache-Control': 'no-cache, no-transform',
              'Connection': 'keep-alive'
            })
            res.write(': connected\n\n')
            const hb = setInterval(() => res.write(': keepalive\n\n'), 25000)
            req.on('close', () => clearInterval(hb))
            return
          }
          return sendJson(res, 200, {
            server: SERVER_NAME,
            version: SERVER_VERSION,
            mode: 'READ_WRITE_AUDIT_EXPORT',
            endpoint: '/mcp'
          })
        }

        if (req.method === 'POST') {
          const payload = await readJsonBody(req)
          const sid = req.headers['mcp-session-id'] || crypto.randomUUID()
          res.setHeader('mcp-session-id', sid)

          if (Array.isArray(payload)) {
            const responses = (await Promise.all(payload.map(r => handleJsonRpcRequest(r)))).filter(Boolean)
            if (responses.length === 0) {
              res.writeHead(202)
              return res.end()
            }
            return sendJson(res, 200, responses)
          }

          const rpcRes = await handleJsonRpcRequest(payload)
          if (!rpcRes) {
            res.writeHead(202)
            return res.end()
          }
          return sendJson(res, 200, rpcRes)
        }
      }

      // 2. MCP Legacy HTTP+SSE Transport (/sse & /messages)
      if (pathname === '/sse' && req.method === 'GET') {
        const sessionId = crypto.randomUUID()
        res.writeHead(200, {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache, no-transform',
          'Connection': 'keep-alive',
          'X-Accel-Buffering': 'no'
        })

        const keySuffix = API_KEY && urlObj.searchParams.get('api_key') ? `&api_key=${encodeURIComponent(API_KEY)}` : ''
        res.write(`event: endpoint\ndata: /messages?sessionId=${sessionId}${keySuffix}\n\n`)

        const heartbeat = setInterval(() => {
          if (!res.writableEnded) res.write(': ping\n\n')
        }, 25000)

        sseSessions.set(sessionId, { res, heartbeat })
        req.on('close', () => {
          clearInterval(heartbeat)
          sseSessions.delete(sessionId)
        })
        return
      }

      if (pathname === '/messages' && req.method === 'POST') {
        const sessionId = urlObj.searchParams.get('sessionId') || ''
        const session = sseSessions.get(sessionId)
        const payload = await readJsonBody(req)
        const rpcRes = await handleJsonRpcRequest(payload)

        if (session && !session.res.writableEnded && rpcRes) {
          session.res.write(`event: message\ndata: ${JSON.stringify(rpcRes)}\n\n`)
          res.writeHead(202)
          return res.end('Accepted')
        }

        // Fallback if client didn't hold SSE session open
        if (!rpcRes) {
          res.writeHead(202)
          return res.end()
        }
        return sendJson(res, 200, rpcRes)
      }

      // 3. Hermes AI Direct REST & OpenAI Function Calling Bridge
      if (pathname === '/tools' && req.method === 'GET') {
        const format = urlObj.searchParams.get('format')
        if (format === 'openai') {
          return sendJson(res, 200, {
            tools: MCP_TOOLS.map(t => ({
              type: 'function',
              function: {
                name: t.name,
                description: t.description,
                parameters: t.inputSchema
              }
            }))
          })
        }
        return sendJson(res, 200, { mode: 'READ_WRITE_AUDIT_EXPORT', tools: MCP_TOOLS })
      }

      if (pathname === '/reports/download' && req.method === 'GET') {
        const jenisLaporan = urlObj.searchParams.get('jenis_laporan') || urlObj.searchParams.get('jenis') || 'bku'
        const tahunAnggaran = urlObj.searchParams.get('tahun_anggaran') || urlObj.searchParams.get('tahun')
        const bulan = urlObj.searchParams.get('bulan') || ''
        const tipeLaporan = urlObj.searchParams.get('tipe_laporan') || urlObj.searchParams.get('tipe') || urlObj.searchParams.get('periode') || ''
        const tanggalLaporan = urlObj.searchParams.get('tanggal_laporan') || urlObj.searchParams.get('tanggal') || ''
        const format = (urlObj.searchParams.get('format') || 'pdf').toLowerCase()
        const isInline = urlObj.searchParams.get('inline') === '1' || urlObj.searchParams.get('inline') === 'true'

        const result = await executeMcpTool('download_laporan_keuangan', {
          jenis_laporan: jenisLaporan,
          tahun_anggaran: tahunAnggaran ? Number(tahunAnggaran) : undefined,
          bulan: bulan || undefined,
          tipe_laporan: tipeLaporan || undefined,
          tanggal_laporan: tanggalLaporan || undefined,
          format
        })

        const fileBuffer = fs.readFileSync(result.data.file_path)
        const mimeTypes = {
          pdf: 'application/pdf',
          xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          csv: 'text/csv; charset=utf-8',
          json: 'application/json; charset=utf-8'
        }
        const disposition = isInline ? 'inline' : 'attachment'
        res.writeHead(200, {
          'Content-Type': mimeTypes[format] || 'application/octet-stream',
          'Content-Disposition': `${disposition}; filename="${result.data.file_name}"`,
          'Content-Length': fileBuffer.length
        })
        return res.end(fileBuffer)
      }

      if (pathname === '/tools/call' && req.method === 'POST') {
        const body = await readJsonBody(req)
        const toolName = body.name || body.tool
        const toolArgs = body.arguments || body.args || {}
        if (!toolName) {
          return sendJson(res, 400, { success: false, error: 'Field "name" wajib diisi.' })
        }
        const result = await executeMcpTool(toolName, toolArgs)
        return sendJson(res, 200, {
          success: true,
          tool: result.tool,
          mode: result.mode,
          data: result.data,
          markdown: result.markdown
        })
      }

      return sendJson(res, 404, { error: `Endpoint ${pathname} tidak ditemukan.` })
    } catch (err) {
      console.error(`[${SERVER_NAME}] Request error:`, err)
      return sendJson(res, 500, { success: false, error: err.message })
    }
  })

  server.listen(PORT, HOST, () => {
    console.error(`[${SERVER_NAME}] v${SERVER_VERSION} running on http://${HOST}:${PORT} (Mode: READ_WRITE_AUDIT_EXPORT)`)
    console.error(`[${SERVER_NAME}] Endpoints:`)
    console.error(`  - Streamable HTTP MCP : http://${HOST}:${PORT}/mcp`)
    console.error(`  - HTTP+SSE MCP        : http://${HOST}:${PORT}/sse`)
    console.error(`  - OpenAI Tools List   : http://${HOST}:${PORT}/tools?format=openai`)
    console.error(`  - REST Tool Call      : http://${HOST}:${PORT}/tools/call`)
    console.error(`  - Download Report     : http://${HOST}:${PORT}/reports/download`)
  })
}

if (require.main === module) {
  if (transportMode === 'http') {
    startHttpServer()
  } else {
    startStdioServer()
  }
}

module.exports = {
  startHttpServer,
  startStdioServer
}
