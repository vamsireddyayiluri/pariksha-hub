import { createHash } from 'node:crypto';

export interface AdmitCardPdf {
  bytes: Buffer;
  checksum: string;
  verificationToken: string;
}

export interface PdfAdmitCardInput {
  candidateId: string;
  version: number;
  candidateName: string;
  rollNumber: string;
  examName: string;
  examDate: string;
  centreName: string;
  centreAddress: string;
  shiftLabel: string;
}

export function generateAdmitCardPdf(input: PdfAdmitCardInput): AdmitCardPdf {
  const verificationToken = createHash('sha256')
    .update(`${input.candidateId}\n${input.version}\n${input.rollNumber}`)
    .digest('hex');
  const fields = [
    'PARIKSHAHUB ADMIT CARD',
    `Candidate: ${input.candidateName}`,
    `Roll number: ${input.rollNumber}`,
    `Exam: ${input.examName}`,
    `Date: ${input.examDate}`,
    `Centre: ${input.centreName}`,
    `Address: ${input.centreAddress}`,
    `Shift: ${input.shiftLabel}`,
    `Card version: ${input.version}`,
    `Verification token: ${verificationToken}`,
  ].map(safePdfText);

  const lines = fields
    .map((field, index) => `${index === 0 ? 'BT /F1 16 Tf 50 760 Td ' : ''}(${field}) Tj${index === fields.length - 1 ? ' ET' : ' 0 -24 Td'}`)
    .join('\n');
  const streamLength = Buffer.byteLength(lines, 'ascii');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${streamLength} >>\nstream\n${lines}\nendstream`,
  ];

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (let index = 0; index < objects.length; index += 1) {
    offsets.push(Buffer.byteLength(pdf, 'ascii'));
    pdf += `${index + 1} 0 obj\n${objects[index]}\nendobj\n`;
  }
  const xrefOffset = Buffer.byteLength(pdf, 'ascii');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1)) {
    pdf += `${offset.toString().padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  const bytes = Buffer.from(pdf, 'ascii');
  return {
    bytes,
    checksum: createHash('sha256').update(bytes).digest('hex'),
    verificationToken,
  };
}

function safePdfText(value: string): string {
  const printable = [...value]
    .map((character) => {
      const code = character.codePointAt(0);
      return code !== undefined && code >= 0x20 && code <= 0x7e ? character : '_';
    })
    .join('');
  return printable.replaceAll('\\', '\\\\').replaceAll('(', '\\(').replaceAll(')', '\\)');
}
