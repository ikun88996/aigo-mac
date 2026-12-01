// bufferDirectionAddon.getBuffer(address, len) 在 Windows 上做零拷贝取内存；
// macOS 侧先用分配式实现顶替，保持 API 与签名一致。
exports.getBuffer = function (address, len) {
  return Buffer.alloc(Number(len) || 0);
};
