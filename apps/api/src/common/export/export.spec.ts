import { col, neutraliseFormula, type Sheet, toCsv, toRawCsv } from './table.js';
import { columnLetter, escapeXml, sheetNames, toXlsx } from './xlsx.js';
import { unzip } from './unzip.js';
import { zip } from './zip.js';

const sheet: Sheet = {
  name: 'Sales',
  columns: [col('Item'), col('Qty', 'number'), col('Net', 'money')],
  rows: [
    ['Haircut, long', 2, '5000.00'],
    ['=HYPERLINK("http://x")', 1, '-100.50'],
    ['සිංහල "quoted"', null, '0.00'],
  ],
};

describe('CSV', () => {
  it('quotes, neutralises formulas and keeps numbers as they are', () => {
    const text = toCsv([sheet]).toString('utf8');
    expect(text.startsWith('\uFEFF')).toBe(true);
    expect(text.slice(1).split('\r\n')).toEqual([
      'Item,Qty,Net',
      '"Haircut, long",2,5000.00',
      `"'=HYPERLINK(""http://x"")",1,-100.50`,
      '"සිංහල ""quoted""",,0.00',
      '',
    ]);
  });

  it('writes several sheets as titled sections', () => {
    const text = toCsv([sheet, { ...sheet, name: 'Staff', rows: [] }]).toString('utf8');
    expect(text).toContain('\r\n\r\nStaff\r\nItem,Qty,Net\r\n');
  });

  it('neutralises every formula trigger', () => {
    for (const s of ['=1', '+1', '-1', '@x', '\tx', '\rx'])
      expect(neutraliseFormula(s)).toBe(`'${s}`);
    expect(neutraliseFormula('Rent')).toBe('Rent');
  });
});

describe('ZIP', () => {
  it('round-trips stored and deflated entries', () => {
    const entries = [
      { name: 'a.txt', data: Buffer.from('hello '.repeat(200)) },
      { name: 'ඔ/b.bin', data: Buffer.from([1, 2, 3]) },
      { name: 'empty', data: Buffer.alloc(0) },
    ];
    const files = unzip(zip(entries));
    expect([...files.keys()]).toEqual(['a.txt', 'ඔ/b.bin', 'empty']);
    for (const e of entries) expect(files.get(e.name)?.equals(e.data)).toBe(true);
  });
});

describe('XLSX', () => {
  it('names columns and worksheets the way Excel expects', () => {
    expect([0, 25, 26, 27, 701, 702].map(columnLetter)).toEqual([
      'A',
      'Z',
      'AA',
      'AB',
      'ZZ',
      'AAA',
    ]);
    expect(sheetNames(['P&L: 2026/12', 'Sales', 'sales', 'x'.repeat(40)])).toEqual([
      'P&L  2026 12',
      'Sales',
      'sales (2)',
      'x'.repeat(31),
    ]);
    expect(escapeXml('<a & "b">\u0001')).toBe('&lt;a &amp; &quot;b&quot;&gt;');
  });

  it('writes a workbook with typed cells', () => {
    const files = unzip(toXlsx([sheet, { ...sheet, name: 'Two' }]));
    expect([...files.keys()]).toEqual(
      expect.arrayContaining([
        '[Content_Types].xml',
        '_rels/.rels',
        'xl/workbook.xml',
        'xl/styles.xml',
        'xl/worksheets/sheet1.xml',
        'xl/worksheets/sheet2.xml',
      ]),
    );
    const ws = files.get('xl/worksheets/sheet1.xml')!.toString('utf8');
    expect(ws).toContain('<c r="C2" s="2"><v>5000.00</v></c>');
    expect(ws).toContain('<c r="B2" s="3"><v>2</v></c>');
    // Strings are inline strings: never evaluated as formulas.
    expect(ws).toContain(
      '<c r="A3" t="inlineStr"><is><t xml:space="preserve">=HYPERLINK(&quot;http://x&quot;)</t></is></c>',
    );
    expect(files.get('xl/workbook.xml')!.toString('utf8')).toContain('name="Two"');
  });
});

describe('raw CSV (data export)', () => {
  it('keeps values exactly, tells null from empty, and has no byte order mark', () => {
    const text = toRawCsv(
      ['amount', 'note', 'empty', 'missing'],
      [['-12.50', '=SUM(A1), "x"', '', null]],
    ).toString('utf8');
    expect(text).toBe('amount,note,empty,missing\r\n-12.50,"=SUM(A1), ""x""","",\r\n');
  });
});
