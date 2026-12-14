/** EAN-13 / EAN-8 kontrol hanesi; 12 haneli kodlar burada genelde dahili kod olduğundan kontrol edilmez. */
export function barcodeCheckOk(code: string): boolean | null {
  const trimmed = code.trim()
  if (!/^\d+$/.test(trimmed) || ![8, 13].includes(trimmed.length)) return null
  const body = [...trimmed.slice(0, -1)].map(Number).reverse()
  const sum = body.reduce((total, digit, index) => total + digit * (index % 2 === 0 ? 3 : 1), 0)
  return (10 - (sum % 10)) % 10 === Number(trimmed[trimmed.length - 1])
}
