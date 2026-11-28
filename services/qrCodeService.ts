import QRCode from 'qrcode';

const QR_OPTS = {
  errorCorrectionLevel: 'M' as const,
  scale: 4,
  margin: 1,
  color: { dark: '#000000', light: '#ffffff' },
};

export const qrCodeService = {
  async toDataUrl(text: string) {
    return QRCode.toDataURL(text, QR_OPTS);
  },
  // PNG buffer for email attachments — data: URIs get stripped by Gmail
  // and friends, so ticket emails attach the image and reference it by cid.
  async toBuffer(text: string) {
    return QRCode.toBuffer(text, QR_OPTS);
  },
};
