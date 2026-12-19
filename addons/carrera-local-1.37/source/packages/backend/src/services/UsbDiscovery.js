import { SerialService } from "./serial.js";

/** Identifies a CU using only its version command; never sends race commands. */
export async function probeCu(
  address,
  { createSerial = () => new SerialService(), timeout = 1000 } = {},
) {
  const link = createSerial();
  let timer;
  let onData;
  let onError;
  try {
    link.on("error", () => {});
    await link.connect(address);
    const answer = new Promise((resolve, reject) => {
      onData = resolve;
      onError = reject;
      link.on("data", onData);
      link.on("error", onError);
      timer = setTimeout(
        () => reject(new Error("USB CU version timeout")),
        timeout,
      );
    });
    const [, frame] = await Promise.all([link.send(Buffer.from("0")), answer]);
    const sum = [...frame.subarray(0, -1)].reduce((a, b) => a + b, 0) & 15;
    return (
      frame.length === 6 &&
      /^0[0-9]{4}/.test(frame.toString("ascii")) &&
      frame[5] === 0x30 + sum
    );
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
    await link.disconnect().catch(() => {});
    if (onData) link.off("data", onData);
    if (onError) link.off("error", onError);
    // Keep error handling until all native port callbacks have settled.
  }
}

/** Polls USB topology, publishes verified CUs, and respects manual disconnect and autoConnect. */
export class UsbDiscovery {
  constructor({
    cu,
    sync,
    prisma,
    io,
    probe = probeCu,
    now = Date.now,
    interval = 3000,
  }) {
    Object.assign(this, { cu, sync, prisma, io, probe, now });
    this.devices = [];
    this.verified = new Map();
    this.retryAt = new Map();
    this.pending = null;
    this.closed = false;
    this.generation = 0;
    this.onClient = (socket) => socket.emit("cu:usb-devices", this.devices);
    io?.on("connection", this.onClient);
    this.timer = setInterval(
      () =>
        void this.check().catch((e) =>
          console.warn("[USB detection]", e.message),
        ),
      interval,
    );
    this.timer.unref?.();
  }

  check() {
    if (this.closed) return Promise.resolve();
    if (this.pending) return this.pending;
    this.pending = this.scan().finally(() => {
      this.pending = null;
    });
    return this.pending;
  }

  async scan() {
    const generation = this.generation;
    const ports = await this.cu.serial.list();
    const addresses = new Set(ports.map((p) => p.address));
    for (const cache of [this.verified, this.retryAt])
      for (const address of cache.keys())
        if (!addresses.has(address)) cache.delete(address);
    for (const port of ports) {
      if (this.closed || generation !== this.generation) return;
      if (this.cu.isConnected() && this.cu.address === port.address)
        this.verified.set(port.address, port);
      const busy =
        this.cu.isConnected() ||
        this.cu.carreraRecovery.pending ||
        this.sync.getDevice()?.isConnected?.();
      if (
        !busy &&
        !this.verified.has(port.address) &&
        (this.retryAt.get(port.address) || 0) <= this.now()
      ) {
        this.retryAt.set(port.address, this.now() + 15000);
        if (await this.probe(port.address))
          this.verified.set(port.address, port);
      }
    }
    if (this.closed || generation !== this.generation) return;
    const devices = [...this.verified.values()];
    if (JSON.stringify(devices) !== JSON.stringify(this.devices)) {
      this.devices = devices;
      this.io?.emit("cu:usb-devices", this.devices);
    }
    const recovery = this.cu.carreraRecovery;
    if (
      !this.devices.length ||
      this.cu.isConnected() ||
      recovery.pending ||
      this.sync.getDevice()?.isConnected?.()
    )
      return;
    if (recovery.snapshot().code === "manual") return;
    const preference = await this.prisma.preference.findUnique({
      where: { key: "autoConnect" },
    });
    if (
      preference?.value !== "true" ||
      this.closed ||
      generation !== this.generation
    )
      return;
    const device = this.devices[0];
    await recovery.connect(device.address);
    await this.prisma.device.upsert({
      where: { address: device.address },
      update: { lastConnected: new Date(), name: device.name },
      create: {
        address: device.address,
        name: device.name,
        type: "cu",
        lastConnected: new Date(),
      },
    });
  }

  async pause() {
    this.generation++;
    await this.pending?.catch(() => {});
  }

  close() {
    this.closed = true;
    this.generation++;
    clearInterval(this.timer);
    this.io?.off("connection", this.onClient);
  }
}
