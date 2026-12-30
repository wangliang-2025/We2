// 只在测试子进程中加载。外部 HTTPS 请求转到隔离的本机协议模拟服务。
const dns = require("node:dns/promises");
const https = require("node:https");
const http = require("node:http");
const assert = require("node:assert/strict");
const original = dns.lookup;
const hosts = ["sctapi.ftqq.com", "api.day.app", "ntfy.sh", "model.example.test", "other.example.test", "private.example.test"];
dns.lookup = async function(host, opts) {
  if (!hosts.includes(host)) return original(host, opts);
  return [{ family: 4, address: host === "private.example.test" ? "127.0.0.1" : "93.184.216.34" }];
};
https.request = function(options, callback) {
  assert.ok(hosts.includes(options.servername));
  assert.equal(options.hostname, "93.184.216.34");
  assert.equal(options.headers.Host, options.servername);
  return http.request({ ...options, hostname: "127.0.0.1", port: Number(process.env.MOCK_PORT) }, callback);
};
