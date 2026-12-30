// Shared decoder extracted from GitHub index V10.79, isolated from the DOM.
const window={Multi19:{brand:v=>v==='Garmin'?v:''},DopamineDirectImportCore:{MAX_BYTES:8388608,localParts:()=>null}},w=window;
w.valid992=z=>!!z&&Object.keys(z).every(k=>['seconds','bounds'].includes(k))&&Array.isArray(z.seconds)&&[5,6].includes(z.seconds.length)&&z.seconds.every(v=>Number.isFinite(v)&&v>=0)&&z.seconds.some(v=>v>0)&&z.seconds.reduce((a,b)=>a+b,0)<=86460&&Array.isArray(z.bounds)&&z.bounds.length<=6&&z.bounds.every((v,i,a)=>Number.isInteger(v)&&v>0&&v<=254&&(!i||a[i-1]<v));
w.fit992=(messages,u16,session)=>{
 const read=(m,n)=>m?.fields?.find(x=>x.fieldNumber===n);
 for(const m of [...messages,session]){
 try{
 if(!m||m!==session&&u16(m,0)!==18)continue;
 const f=read(m,m===session?65:2);
 if(!f||(f.baseType&31)!==6||![20,24].includes(f.size)||f.bytes.length!==f.size)continue;
 const v=new DataView(f.bytes.buffer,f.bytes.byteOffset,f.size);
 const seconds=Array.from({length:f.size/4},(_,i)=>v.getUint32(i*4,m.littleEndian)/1000);
 const b=m===session?null:read(m,6),z={seconds,bounds:[]};
 if(!valid992(z))continue;
 if(b&&(b.baseType&31)===2){z.bounds=Array.from(b.bytes).filter(x=>x!==255);if(!valid992(z))z.bounds=[]}
 return z
 }catch{}
 }
 return null
};
const valid992=w.valid992;
w.fitWeather994=(rows,enumVal,s8,u32,ts,start,duration)=>{
 if(!Number.isFinite(start)||!(duration>0))return null;
 let result=null,delta=Infinity;
 for(const row of rows)try{
 if(enumVal(row,0)!==0)continue;
 const date=ts(u32(row,9)??u32(row,253)),code=['soleil','nuageux','nuageux','pluie','neige','vent','orage',null,'brouillard',null,null,'pluie','orage',null,'pluie','pluie','neige','neige',null,null,'nuageux'][enumVal(row,2)];
 if(!code||!Number.isFinite(date)||date<start-3600000||date>start+duration*1000)continue;
 const diff=Math.abs(date-start-duration*500);
 if(diff<delta){const t=s8(row,1);result={date,code,temp:Number.isFinite(t)&&t>=-80&&t<=60?t:null};delta=diff}
 }catch{}
 return result
};

/*! fit-file-parser 6.2.10 raw reader — https://github.com/jimmykane/fit-parser
The MIT License (MIT)

Copyright (c) 2015 Pierre Jacquier
http://pierrejacquier.com | @pierremtb

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.


Local modification: hard limits of 50,000 sensor records and 200,000 total messages/definitions. No Garmin SDK source is included.
*/
(function(){
'use strict';
const FIT_EPOCH_MS = 631065600000;
const FIT_BASE_TYPE_WIDTHS = new Map([
    [0, 1],
    [1, 1],
    [2, 1],
    [3, 2],
    [4, 2],
    [5, 4],
    [6, 4],
    [7, 1],
    [8, 4],
    [9, 8],
    [10, 1],
    [11, 2],
    [12, 4],
    [13, 1],
    [14, 8],
    [15, 8],
    [16, 8],
]);
const FIT_UNSIGNED_SCALAR_BASE_TYPES = new Set([0, 2, 4, 6, 10, 11, 12, 13]);
const CRC_TABLE = [
    0,
    0xCC01,
    0xD801,
    0x1400,
    0xF001,
    0x3C00,
    0x2800,
    0xE401,
    0xA001,
    0x6C00,
    0x7800,
    0xB401,
    0x5000,
    0x9C01,
    0x8801,
    0x4400,
];
/** Error thrown when the strict raw-message reader rejects a FIT input. */
class FitMessageReaderError extends Error {
    constructor(code) {
        super(code);
        this.name = 'FitMessageReaderError';
        this.code = code;
    }
}
function calculateCRC(bytes) {
    let value = 0;
    for (const byte of bytes) {
        value = (value >>> 4) ^ CRC_TABLE[value & 15] ^ CRC_TABLE[byte & 15];
        value = (value >>> 4) ^ CRC_TABLE[value & 15] ^ CRC_TABLE[byte >>> 4];
    }
    return value;
}
/** Returns the five-bit FIT base-type identifier, or null for reserved/unknown values. */
function getFitBaseTypeId(baseType) {
    if (!Number.isInteger(baseType) || baseType < 0 || baseType > 0xFF) {
        return null;
    }
    if (baseType & 0x60) {
        return null;
    }
    const id = baseType & 0x1F;
    return FIT_BASE_TYPE_WIDTHS.has(id) ? id : null;
}
function isValidFieldDefinition(field) {
    const baseTypeId = getFitBaseTypeId(field.baseType);
    const width = baseTypeId === null
        ? undefined
        : FIT_BASE_TYPE_WIDTHS.get(baseTypeId);
    return width !== undefined
        && field.size > 0
        && (baseTypeId === 7 || field.size % width === 0);
}
/**
 * Reads an unsigned one-, two-, or four-byte raw field without profile scaling.
 * @returns The raw value, or undefined for a missing field or FIT invalid sentinel.
 * @throws TypeError if a present field does not match the expected width/type.
 */
function readFitUnsignedField(field, expectedBaseType, size, littleEndian) {
    if (!field) {
        return undefined;
    }
    const expectedType = getFitBaseTypeId(expectedBaseType);
    const actualType = getFitBaseTypeId(field.baseType);
    const compatibleByte = size === 1
        && expectedType !== null
        && actualType !== null
        && [0, 2, 13].includes(expectedType)
        && [0, 2, 13].includes(actualType);
    if (expectedType === null
        || actualType === null
        || !FIT_UNSIGNED_SCALAR_BASE_TYPES.has(expectedType)
        || FIT_BASE_TYPE_WIDTHS.get(expectedType) !== size
        || field.size !== size
        || !(field.bytes instanceof Uint8Array)
        || field.bytes.byteLength !== field.size
        || (actualType !== expectedType && !compatibleByte)) {
        throw new TypeError('FIT field does not match the expected unsigned type');
    }
    const view = new DataView(field.bytes.buffer, field.bytes.byteOffset, field.bytes.byteLength);
    const value = size === 1
        ? view.getUint8(0)
        : size === 2
            ? view.getUint16(0, littleEndian)
            : view.getUint32(0, littleEndian);
    const invalid = [10, 11, 12].includes(expectedType)
        ? 0
        : size === 1
            ? 0xFF
            : size === 2
                ? 0xFFFF
                : 0xFFFFFFFF;
    return value === invalid ? undefined : value;
}
/**
 * Reads UTF-8 bytes, removes trailing NUL padding, and preserves interior NUL separators.
 * @returns The decoded string, or undefined when the field is absent or empty after removing trailing NULs.
 * @throws TypeError for an incompatible field or invalid UTF-8.
 */
function readFitStringField(field) {
    if (!field) {
        return undefined;
    }
    if (getFitBaseTypeId(field.baseType) !== 7
        || field.size <= 0
        || !(field.bytes instanceof Uint8Array)
        || field.bytes.byteLength !== field.size) {
        throw new TypeError('FIT field is not a string');
    }
    const value = new TextDecoder('utf-8', {
        fatal: true,
        ignoreBOM: true,
    }).decode(field.bytes).replace(/\0+$/, '');
    return value || undefined;
}
function readTimestamp(field, bytes, littleEndian) {
    if (field.size !== 4 || (field.baseType & 0x1F) !== 6) {
        throw new FitMessageReaderError('invalid_structure');
    }
    const value = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0, littleEndian);
    return value === 0xFFFFFFFF ? undefined : value;
}
function validateOptions(options) {
    var _a;
    if (!options || typeof options !== 'object' || Array.isArray(options)) {
        throw new FitMessageReaderError('invalid_input');
    }
    const maxInputBytes = (_a = options.maxInputBytes) !== null && _a !== void 0 ? _a : Number.POSITIVE_INFINITY;
    if (maxInputBytes !== Number.POSITIVE_INFINITY
        && (!Number.isSafeInteger(maxInputBytes) || maxInputBytes < 0)) {
        throw new FitMessageReaderError('invalid_input');
    }
    if (options.messageNumbers === undefined) {
        return { maxInputBytes };
    }
    if (!Array.isArray(options.messageNumbers)) {
        throw new FitMessageReaderError('invalid_input');
    }
    const selectedMessages = new Set();
    for (const messageNumber of options.messageNumbers) {
        if (!Number.isSafeInteger(messageNumber)
            || messageNumber < 0
            || messageNumber > 0xFFFF) {
            throw new FitMessageReaderError('invalid_input');
        }
        selectedMessages.add(messageNumber);
    }
    return { maxInputBytes, selectedMessages };
}
/**
 * Strictly validates a FIT file and retains raw fields for selected messages.
 * This entry point does not load the semantic FIT profile or format field values.
 * It accepts one complete FIT input, including its CRC; there is no force/recovery mode.
 *
 * @returns Selected messages in wire order, with defensive byte copies, plus
 * nonfatal timestamp issues. Native timestamps use FIT seconds rather than Unix time.
 * @throws FitMessageReaderError for invalid input/options, a size-limit violation,
 * header/checksum errors or invalid message structure.
 */
function readFitMessages(input, options = {}) {
    var _a;
    const { maxInputBytes, selectedMessages } = validateOptions(options);
    if (!(input instanceof ArrayBuffer) && !(input instanceof Uint8Array)) {
        throw new FitMessageReaderError('invalid_input');
    }
    const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
    if (bytes.length > maxInputBytes) {
        throw new FitMessageReaderError('input_limit');
    }
    if (bytes.length < 14) {
        throw new FitMessageReaderError('invalid_header');
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const headerSize = bytes[0];
    if (headerSize !== 12 && headerSize !== 14) {
        throw new FitMessageReaderError('invalid_header');
    }
    const dataEnd = headerSize + view.getUint32(4, true);
    const protocolMajorVersion = bytes[1] >>> 4;
    if ((protocolMajorVersion !== 1 && protocolMajorVersion !== 2)
        || bytes[8] !== 0x2E
        || bytes[9] !== 0x46
        || bytes[10] !== 0x49
        || bytes[11] !== 0x54
        || dataEnd + 2 !== bytes.length) {
        throw new FitMessageReaderError('invalid_header');
    }
    if (headerSize === 14
        && view.getUint16(12, true) !== 0
        && calculateCRC(bytes.subarray(0, 12)) !== view.getUint16(12, true)) {
        throw new FitMessageReaderError('invalid_crc');
    }
    if (calculateCRC(bytes.subarray(0, dataEnd)) !== view.getUint16(dataEnd, true)) {
        throw new FitMessageReaderError('invalid_crc');
    }
    const definitions = new Map();
    const messageIndexes = new Map();
    const messages = [];
    const issues = [];
    let cursor = headerSize;
    let dopamineRecordCount = 0;
    let lastTimestamp;
    const take = (size) => {
        if (cursor + size > dataEnd) {
            throw new FitMessageReaderError('invalid_structure');
        }
        const value = bytes.subarray(cursor, cursor + size);
        cursor += size;
        return value;
    };
    // `take` owns bounds checking and advances the shared cursor for every record component.
    // eslint-disable-next-line no-unmodified-loop-condition
    while (cursor < dataEnd) {
        if (++dopamineRecordCount > 200000) throw new FitMessageReaderError('input_limit');
        const recordHeader = take(1)[0];
        const compressed = (recordHeader & 0x80) !== 0;
        const localMessageNumber = compressed
            ? (recordHeader >> 5) & 3
            : recordHeader & 15;
        if (!compressed && (recordHeader & 0x10) !== 0) {
            throw new FitMessageReaderError('invalid_structure');
        }
        if (!compressed && (recordHeader & 0x40) !== 0) {
            const definitionHeader = take(5);
            if (definitionHeader[0] !== 0 || definitionHeader[1] > 1) {
                throw new FitMessageReaderError('invalid_structure');
            }
            const littleEndian = definitionHeader[1] === 0;
            const globalMessageNumber = littleEndian
                ? definitionHeader[2] | (definitionHeader[3] << 8)
                : (definitionHeader[2] << 8) | definitionHeader[3];
            const selected = selectedMessages === undefined
                || selectedMessages.has(globalMessageNumber);
            const readFields = (count) => {
                const fields = [];
                const fieldNumbers = new Set();
                for (let index = 0; index < count; index++) {
                    const raw = take(3);
                    const field = {
                        fieldNumber: raw[0],
                        size: raw[1],
                        baseType: raw[2],
                    };
                    if (fieldNumbers.has(field.fieldNumber)
                        || field.size === 0
                        || (selected && !isValidFieldDefinition(field))) {
                        throw new FitMessageReaderError('invalid_structure');
                    }
                    fieldNumbers.add(field.fieldNumber);
                    fields.push(field);
                }
                return fields;
            };
            const fields = readFields(definitionHeader[4]);
            const developerFields = [];
            if ((recordHeader & 0x20) !== 0) {
                const developerFieldKeys = new Set();
                const count = take(1)[0];
                for (let index = 0; index < count; index++) {
                    const raw = take(3);
                    const key = `${raw[2]}:${raw[0]}`;
                    if (raw[1] === 0 || developerFieldKeys.has(key)) {
                        throw new FitMessageReaderError('invalid_structure');
                    }
                    developerFieldKeys.add(key);
                    developerFields.push({
                        fieldNumber: raw[0],
                        size: raw[1],
                        developerDataIndex: raw[2],
                    });
                }
            }
            definitions.set(localMessageNumber, {
                globalMessageNumber,
                littleEndian,
                fields,
                developerFields,
            });
            continue;
        }
        if (!compressed && (recordHeader & 0x20) !== 0) {
            throw new FitMessageReaderError('invalid_structure');
        }
        const definition = definitions.get(localMessageNumber);
        if (!definition) {
            throw new FitMessageReaderError('invalid_structure');
        }
        const messageIndex = (_a = messageIndexes.get(definition.globalMessageNumber)) !== null && _a !== void 0 ? _a : 0;
        if (definition.globalMessageNumber === 20 && messageIndex >= 50000) throw new FitMessageReaderError('input_limit');
        messageIndexes.set(definition.globalMessageNumber, messageIndex + 1);
        const selected = selectedMessages === undefined
            || selectedMessages.has(definition.globalMessageNumber);
        let timestamp;
        let compressedTimestamp;
        if (compressed) {
            const timestampField = definition.fields[0];
            if (!timestampField
                || timestampField.fieldNumber !== 253
                || timestampField.baseType !== 0x86
                || timestampField.size !== 4
                || lastTimestamp === undefined) {
                throw new FitMessageReaderError('invalid_structure');
            }
            timestamp = Math.floor(lastTimestamp / 32) * 32 + (recordHeader & 31);
            if (timestamp < lastTimestamp) {
                timestamp += 32;
            }
            if (timestamp >= 0xFFFFFFFF) {
                throw new FitMessageReaderError('invalid_structure');
            }
            lastTimestamp = timestamp;
            compressedTimestamp = timestamp;
        }
        const fields = [];
        for (const field of definition.fields) {
            if (compressed && field.fieldNumber === 253) {
                continue;
            }
            const raw = take(field.size);
            if (field.fieldNumber === 253) {
                try {
                    timestamp = readTimestamp(field, raw, definition.littleEndian);
                    lastTimestamp = timestamp;
                }
                catch (_b) {
                    lastTimestamp = undefined;
                    issues.push({
                        code: 'invalid_timestamp',
                        globalMessageNumber: definition.globalMessageNumber,
                        messageIndex,
                    });
                }
            }
            if (selected) {
                fields.push(Object.assign(Object.assign({}, field), { bytes: raw.slice() }));
            }
        }
        const developerFields = [];
        for (const field of definition.developerFields) {
            const raw = take(field.size);
            if (selected) {
                developerFields.push(Object.assign(Object.assign({}, field), { bytes: raw.slice() }));
            }
        }
        if (selected) {
            messages.push(Object.assign(Object.assign(Object.assign({ globalMessageNumber: definition.globalMessageNumber, messageIndex, littleEndian: definition.littleEndian }, (timestamp === undefined ? {} : { timestamp })), (compressedTimestamp === undefined ? {} : { compressedTimestamp })), { fields,
                developerFields }));
        }
    }
    return {
        protocolVersion: bytes[1],
        profileVersion: view.getUint16(2, true),
        messages,
        issues,
    };
}
/**
 * Converts a native FIT timestamp to Unix milliseconds, suitable for new Date().
 * @throws RangeError for a non-integer or a value outside the valid FIT uint32 timestamp range.
 */
function fitTimestampToUnixMilliseconds(timestamp) {
    if (!Number.isSafeInteger(timestamp) || timestamp < 0 || timestamp >= 0xFFFFFFFF) {
        throw new RangeError('FIT timestamp must be an integer between 0 and 4294967294');
    }
    return FIT_EPOCH_MS + timestamp * 1000;
}

window.DopamineFitReader=Object.freeze({readFitMessages,readFitUnsignedField,readFitStringField,fitTimestampToUnixMilliseconds,FitMessageReaderError});
})();

(function () {
  'use strict';
  // Field identifiers/scales follow the MIT interoperability profile shipped in
  // fit-file-parser 6.2.10. Only the displayed activity summary is persisted.
  const R = window.DopamineFitReader;
  const field = (message, id) => message?.fields.find(f => f.fieldNumber === id);
  function unsigned(message, id, type, width) {
    try { return R.readFitUnsignedField(field(message, id), type, width, message.littleEndian) ?? null; }
    catch (error) { throw new Error('Un champ du fichier FIT a un format inattendu. Réexporte le fichier original de cette activité.'); }
  }
  const enumValue = (m, id) => unsigned(m, id, 0, 1);
  const u8 = (m, id) => unsigned(m, id, 2, 1);
  function s8(m, id) {
    const f=field(m,id);
    if(!f || (f.baseType&31)!==1 || f.size!==1) return null;
    const n=new DataView(f.bytes.buffer,f.bytes.byteOffset,1).getInt8(0);
    return n===127?null:n;
  }
  const u16 = (m, id) => unsigned(m, id, 0x84, 2);
  const u32 = (m, id) => unsigned(m, id, 0x86, 4);
  function signed32(message, id) {
    const f = field(message, id); if (!f) return null;
    if (f.baseType !== 0x85 || f.size !== 4) throw new Error('Un champ de position GPS FIT est invalide.');
    const n = new DataView(f.bytes.buffer, f.bytes.byteOffset, 4).getInt32(0, message.littleEndian);
    return n === 0x7fffffff ? null : n;
  }
  function label(message, id) {
    try { return R.readFitStringField(field(message, id)) || ''; }
    catch (error) { return ''; }
  }
  const inRange = (value, min, max) => Number.isFinite(value) && value >= min && value <= max ? value : null;
  const scaled = (value, divisor = 1, offset = 0) => value === null ? null : value / divisor + offset;
  const average = values => { const v = values.filter(x => Number.isFinite(x)); return v.length ? v.reduce((a,b) => a+b,0)/v.length : null; };
  const maximum = values => { let n = null; for (const v of values) if (Number.isFinite(v) && (n === null || v > n)) n=v; return n; };
  const round = (n, decimals = 1) => n === null ? null : Number(n.toFixed(decimals));
  function mapSport(code) {
    if (code === null) return '';
    if ([1,66].includes(code)) return 'course';
    if ([2,21].includes(code)) return 'velo';
    if (code === 5) return 'natation';
    if ([11,16,17,65].includes(code)) return 'marche';
    return 'autres';
  }
  function timestamp(value) {
    return value === null || value === undefined ? null : R.fitTimestampToUnixMilliseconds(value);
  }
  function haversine(a,b) {
    const rad=Math.PI/180,dl=(b.lat-a.lat)*rad,dn=(b.lon-a.lon)*rad;
    const h=Math.sin(dl/2)**2+Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin(dn/2)**2;
    return 6371000*2*Math.atan2(Math.sqrt(Math.max(0,Math.min(1,h))),Math.sqrt(Math.max(0,1-h)));
  }
  function decode71(input, fileName = '', privateArchive=false) {
    const C = window.DopamineDirectImportCore;
    if (!R || !C) throw new Error('Le lecteur FIT est indisponible. Recharge la page.');
    let decoded;
    try { decoded = R.readFitMessages(input, {maxInputBytes:C.MAX_BYTES,messageNumbers:[0,18,19,20,23,34,101,128,207,216]}); }
    catch (error) {
      const messages={input_limit:'Le fichier dépasse la limite de 8 Mo, de 50 000 relevés ou de 200 000 messages FIT.',invalid_crc:'Le contrôle d’intégrité du fichier FIT a échoué. Réexporte le fichier original ; aucun import n’a été effectué.',invalid_header:'Ce fichier FIT est incomplet ou n’est pas un fichier FIT unique. Si tu as téléchargé un ZIP, utilise « Extraire tout » puis choisis le fichier .fit.',invalid_structure:'Le fichier FIT contient une structure invalide ou non prise en charge. Réexporte le fichier original.'};
      throw new Error(messages[error.code] || 'Ce fichier FIT ne peut pas être lu. Choisis le fichier original d’une activité.');
    }
    const all=decoded.messages, of=n=>all.filter(m=>m.globalMessageNumber===n), ids=of(0), sessions=of(18), activities=of(34), records=of(20), laps=of(19);
    if (ids.length !== 1 || enumValue(ids[0],0) !== 4) throw new Error('Choisis un fichier FIT d’activité réalisée. Les parcours, séances planifiées et données de santé ne s’importent pas ici.');
    if (sessions.length !== 1 || activities.some(m=>(u16(m,1)??1)>1)) throw new Error('Ce fichier FIT contient plusieurs disciplines ou aucun résumé unique. Exporte une activité simple ; les fichiers triathlon/multisports ne sont pas encore pris en charge.');
    if (!privateArchive && all.some(m=>(m.globalMessageNumber===0 && (u16(m,1)===265 || /strava/i.test(label(m,8)))) || (m.globalMessageNumber===23 && (u16(m,2)===265 || /strava/i.test(label(m,27)))) || (m.globalMessageNumber===207 && u16(m,2)===265))) throw new Error('Ce fichier est identifié comme provenant de Strava. Utilise le fichier d’origine de ton appareil ou de son fabricant.');
    const fileManufacturer=u16(ids[0],1),creatorDevice=of(23).find(m=>u8(m,0)===0),creatorManufacturer=creatorDevice?u16(creatorDevice,2):null;
    const garminOrigin=fileManufacturer===1||(fileManufacturer===null&&creatorManufacturer===1);
    const deviceModel=(label(ids[0],8)||(creatorDevice&&creatorManufacturer===1?label(creatorDevice,27):'')).trim().slice(0,100)||null;
    const deviceAttribution=garminOrigin?{manufacturer:'Garmin',deviceModel}:null;
    if (decoded.issues.length) throw new Error('Certains horaires FIT sont invalides. Réexporte le fichier original de cette activité.');
    const session=sessions[0], sportCode=enumValue(session,5);
 const zones992=window.fit992(of(216),u16,session);
    if (sportCode===18 || sportCode===3) throw new Error('Ce fichier FIT est multisport ou décrit une transition. Exporte chaque discipline séparément.');
    const warnings=[], points=[]; let previous=null;
    for (const r of records) {
      const latRaw=signed32(r,0),lonRaw=signed32(r,1);
      let lat=scaled(latRaw,2147483648/180),lon=scaled(lonRaw,2147483648/180);
      if ((lat!==null&&(lat<-90||lat>90)) || (lon!==null&&(lon<-180||lon>180))) throw new Error('Le fichier FIT contient des coordonnées GPS hors limites.');
      if(lat===null||lon===null){lat=null;lon=null;}
      const at=timestamp(r.timestamp??null);
      if(at!==null&&previous!==null&&at<previous)throw new Error('Les heures du fichier FIT ne suivent pas l’ordre de la sortie.');
      if(at!==null)previous=at;
      const cadence=u8(r,4),fraction=scaled(u8(r,53),128);
      const dynamics={verticalOscillationMm:inRange(scaled(u16(r,39),10),0,200),groundContactTimeMs:inRange(scaled(u16(r,41),10),0,1200),verticalRatioPct:inRange(scaled(u16(r,83),100),0,30),strideLengthMm:inRange(scaled(u16(r,85),10),0,3500),groundContactBalancePct:inRange(scaled(u16(r,84),100),0,100)};
      points.push({...dynamics,lat,lon,time:at,alt:inRange(scaled(u32(r,78)??u16(r,2),5,-500),-500,12000),hr:inRange(u8(r,3),25,250),cad:inRange(cadence===null?scaled(u16(r,52),256):cadence+(fraction??0),0,300),watts:inRange(u16(r,7),0,3000),temp:inRange(s8(r,13),-50,80),speed:inRange(scaled(u32(r,73)??u16(r,6),1000),0,80),distance:inRange(scaled(u32(r,5),100),0,1000000)});
    }
    const groups=[]; let group=[];
    for(const p of points){if(p.lat===null){if(group.length)groups.push(group);group=[];}else group.push(p);}
    if(group.length)groups.push(group);
    // Missing positions before the GPS fix or after stopping do not split the
    // recorded trace. A real internal gap does: never join across that gap.
    const singleTrace=groups.length===1&&groups[0].length>=2;
    const timer=scaled(u32(session,8),1000),elapsed=scaled(u32(session,7),1000),durationSeconds=(timer!==null&&timer>0)?timer:(elapsed!==null&&elapsed>0?elapsed:null);
    if(durationSeconds!==null&&durationSeconds>86400)throw new Error('Cette activité dépasse 24 heures.');
    const recordedDistance=scaled(u32(session,9),100),lastRecordDistance=maximum(points.map(p=>p.distance));
    let gpsDistance=0; for(const g of groups)for(let i=1;i<g.length;i++)gpsDistance+=haversine(g[i-1],g[i]);
    const distanceMeters=recordedDistance??lastRecordDistance??(groups.some(g=>g.length>1)?gpsDistance:null);
    if(distanceMeters!==null&&distanceMeters>1000000)throw new Error('Cette activité dépasse 1 000 km.');
    const startMs=timestamp(u32(session,2))??points.find(p=>p.time!==null)?.time??null;
    if(durationSeconds===null)warnings.push('La durée n’est pas fournie : renseigne la durée réellement effectuée.');
    if(startMs===null)warnings.push('L’heure de départ n’est pas fournie : renseigne la date et l’heure réelles.');
    if(distanceMeters===null)warnings.push('La distance n’est pas fournie. Renseigne-la si elle est connue ; une activité sans distance peut rester sans distance.');
    if(!singleTrace)warnings.push(groups.length?'La trace GPS comporte des interruptions : elle ne sera pas conservée pour éviter de les relier.':'Aucun point GPS dans ce fichier : l’activité peut être enregistrée, mais elle ne peut pas servir à créer un segment.');
    else if(groups[0].length!==points.length)warnings.push('Le début ou la fin ne comporte pas de position : seul le tronçon GPS continu peut être conservé.');
    const ascent=u16(session,22),fractionAscent=scaled(u8(session,199),100);
    let elevationM=ascent===null?null:inRange(ascent+(fractionAscent??0),0,20000);
    if(elevationM===null&&points.length>1&&points.every(p=>p.alt!==null)){
      let gain=0; for(let i=1;i<points.length;i++)gain+=Math.max(0,points[i].alt-points[i-1].alt);
      if(gain<=20000)elevationM=Math.round(gain);
    }
    const avgHr=inRange(u8(session,16),25,250),avgCad=inRange(u8(session,18),0,300),cadFraction=scaled(u8(session,92),128),avgWatts=inRange(u16(session,20),0,3000);
    const maxSpeed=inRange(scaled(u32(session,125)??u16(session,15),1000),0,80)??maximum(points.map(p=>p.speed));
    const metrics={averageBpm:round(avgHr??average(points.map(p=>p.hr))),maxHr:inRange(u8(session,17),25,250)??maximum(points.map(p=>p.hr)),averageCadence:round(avgCad===null?average(points.map(p=>p.cad)):avgCad+(cadFraction??0)),maxCadence:inRange(u8(session,19),0,300)??maximum(points.map(p=>p.cad)),averageWatts:round(avgWatts??average(points.map(p=>p.watts))),maxWatts:inRange(u16(session,21),0,3000)??maximum(points.map(p=>p.watts)),maxSpeedKmh:round(scaled(maxSpeed,1/3.6)),calories:inRange(u16(session,11),0,50000),temperatureC:round(average(points.map(p=>p.temp)))};
const pool20=[],boundaries20=new Set();
if(sportCode===5){
 const m=scaled(u16(session,44),100);let end=null;
 if(m>=5&&m<=150)for(const row of of(101)){
   const t=u32(row,2),dt=scaled(u32(row,3),1000);
   if(enumValue(row,12)!==1||!(dt>=.1&&dt<=86400)){end=null;continue}
   if(t!=null){const ms=timestamp(t);if(Number.isFinite(ms)){boundaries20.add(ms);boundaries20.add(ms+Math.round(dt*1000))}}
   pool20.push([m,dt,end==null||t==null||Math.abs(t-end)>1]);end=t==null?null:t+dt
 }
 if(!points.length&&boundaries20.size>=2){
   for(const time of [...boundaries20].sort((a,b)=>a-b))points.push({time,lat:null,lon:null,hr:null,distance:null});
   warnings.push('Relevés limités aux horaires des longueurs. Aucun point cardio ou GPS ajouté.');
 }
 if(pool20.length)warnings.push(pool20.length+' longueurs chronométrées dans le FIT.');
}
    const fitLaps=laps.slice(0,400).map((lap,i)=>({
      number:i+1,elapsed:inRange(scaled(u32(lap,7),1000),0,86400),timer:inRange(scaled(u32(lap,8),1000),0,86400),
      distance:inRange(scaled(u32(lap,9),100),0,1000000),ascent:inRange(u16(lap,21),0,20000),
      descent:inRange(u16(lap,22),0,20000),hr:inRange(u8(lap,15),25,250),maxHr:inRange(u8(lap,16),25,250),
      cadence:inRange(u8(lap,17),0,300),watts:inRange(u16(lap,19),0,3000),maxWatts:inRange(u16(lap,20),0,3000)
    })).filter(l=>l.elapsed!==null||l.timer!==null||l.distance!==null);
    warnings.push(records.length+' relevés FIT lus · '+fitLaps.length+' tours exploitables sur '+laps.length+' · '+(singleTrace?groups[0].length+' points GPS disponibles':'sans trace GPS continue')+'.');
    if(laps.length>400)warnings.push('Seuls les 400 premiers tours sont analysés.');    warnings.push('Le FIT peut contenir des mesures et des tours supplémentaires. Ils seront conservés avec les relevés détaillés seulement si tu autorises leur sauvegarde. Certains champs propres au fabricant peuvent être absents.');
    return {format:'fit',profile54:label(session,110).slice(0,200),course54:label(of(31)[0],5).slice(0,200),zwift26:(fileManufacturer??creatorManufacturer)===260,pool20,weather994:window.fitWeather994(of(128),enumValue,s8,u32,timestamp,startMs,durationSeconds),zones992,fitTotalLaps:laps.length,fitElapsed:elapsed,name:(label(session,110)||String(fileName).replace(/\.fit$/i,'')||'Mon activité importée').slice(0,200),sport:mapSport(sportCode),groups,points,startMs,local:C.localParts(startMs),durationSeconds,durationMethod:timer!==null&&timer>0?'Durée active enregistrée dans le FIT, pauses exclues':'Durée écoulée fournie par le FIT',distanceMeters,distanceMethod:recordedDistance!==null?'Distance du résumé FIT':lastRecordDistance!==null?'Distance cumulée enregistrée dans le FIT':distanceMeters!==null?'Distance calculée sur les portions GPS disponibles':'Distance absente du fichier',elevationM:elevationM===null?null:Math.round(elevationM),elevationMethod:ascent!==null?'Dénivelé fourni par le résumé FIT':'Dénivelé estimé sur les altitudes disponibles',metrics,sensorMethod:'Résumé fourni par l’appareil en priorité ; sinon moyenne simple des relevés disponibles. La cadence est conservée dans son unité FIT (cycles/min), sans conversion automatique en pas/min.',tracePoints:singleTrace?groups[0].map(p=>[p.lat,p.lon]):[],warnings,fitSportCode:sportCode,fitSubSportCode:enumValue(session,6),fitLaps,fitRecordCount:points.length,deviceAttribution};
  }
  const parse=(input,name)=>decode71(input,name,false);
  const readPrivate71=(input,name)=>({...decode71(input,name,true),privateArchive71:true});
  window.DopamineFitImport=Object.freeze({parse,readPrivate71,mapSport,version:'1',decoder:'fit-file-parser 6.2.10 (MIT)'});
})();
(function (global) {
  'use strict';
  const COLUMNS=['t','d','lat','lon','alt','hr','cad','watts','break'];
  const FORMATS=new Set(['fit','gpx','tcx','garmin_json']),MAX_SAMPLES=50000,MAX_BYTES=8*1024*1024;
  const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k),obj=o=>o&&typeof o==='object'&&!Array.isArray(o);
  const fail=(code,message)=>Object.assign(new Error(message),{code});
  const num=(v,min,max)=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max;
  function attribution(v){if(v==null)return null;if(!obj(v)||Object.keys(v).some(k=>!['manufacturer','deviceModel'].includes(k))||!global.Multi19.brand(v.manufacturer)||!(v.deviceModel===null||typeof v.deviceModel==='string'&&v.deviceModel.length<=100&&!/[\x00-\x1f\x7f]/.test(v.deviceModel)))throw fail('stream_invalid','L’attribution du fichier est invalide.');return {manufacturer:global.Multi19.brand(v.manufacturer),deviceModel:v.deviceModel};}
  function validate(stream){
    const keys=['schemaVersion','fileSha256','format','startTime','columns','samples','distanceMethod','timeMethod','gpsKept','deviceAttribution'];
    if(!obj(stream)||keys.some(k=>!own(stream,k))||Object.keys(stream).some(k=>!keys.includes(k)&&k!=='fitExtras'))throw fail('stream_invalid','Le format des relevés détaillés est invalide.');
    if(stream.schemaVersion!==1||!FORMATS.has(stream.format)||typeof stream.fileSha256!=='string'||!/^[a-f0-9]{64}$/.test(stream.fileSha256)||JSON.stringify(stream.columns)!==JSON.stringify(COLUMNS)||!['device','gps','unavailable'].includes(stream.distanceMethod)||stream.timeMethod!=='elapsed'||typeof stream.gpsKept!=='boolean'||typeof stream.startTime!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(stream.startTime)||!Number.isFinite(Date.parse(stream.startTime))||new Date(stream.startTime).toISOString()!==stream.startTime)throw fail('stream_invalid','Les métadonnées des relevés sont invalides.');
    attribution(stream.deviceAttribution);
    if(!Array.isArray(stream.samples)||stream.samples.length<2||stream.samples.length>MAX_SAMPLES)throw fail('stream_invalid','Il faut entre 2 et 50 000 relevés horodatés.');
    let prev=-1;
    for(let i=0;i<stream.samples.length;i++){
      const p=stream.samples[i];if(!Array.isArray(p)||p.length!==9||!num(p[0],0,86400)||p[0]<=prev||i===0&&p[0]!==0||![0,1].includes(p[8])||i===0&&p[8]!==1)throw fail('stream_invalid','Les horaires doivent être strictement croissants.');prev=p[0];
      const ranges=[[1,0,1000000],[2,-90,90],[3,-180,180],[4,-500,12000],[5,25,250],[6,0,300],[7,0,3000]];
      for(const [k,min,max]of ranges)if(p[k]!==null&&!num(p[k],min,max))throw fail('stream_invalid','Une mesure détaillée est invalide.');
      if((p[2]===null)!==(p[3]===null)||!stream.gpsKept&&(p[2]!==null||p[3]!==null)||stream.distanceMethod==='unavailable'&&p[1]!==null)throw fail('stream_invalid','Les positions ou distances ne correspondent pas aux choix de conservation.');
    }
    // Anciennes sauvegardes sans fitExtras restent lisibles. Les nouvelles séries
    // gardent les 9 colonnes historiques pour éviter de casser zones et records.
    if(own(stream,'fitExtras')){
      const x=stream.fitExtras;
      if(stream.format!=='fit'||!obj(x)||Object.keys(x).some(k=>!['temperatureC','laps','sportCode','subSportCode','runningDynamics','garminZones992'].includes(k)))throw fail('stream_invalid','Les données FIT supplémentaires sont invalides.');
      if(own(x,'temperatureC')&&(!Array.isArray(x.temperatureC)||x.temperatureC.length!==stream.samples.length||x.temperatureC.some(n=>n!==null&&!num(n,-50,80))))throw fail('stream_invalid','La série de température FIT est invalide.');if(own(x,'garminZones992')&&!window.valid992(x.garminZones992))throw fail('stream_invalid','Zones FIT invalides');
      if(own(x,'runningDynamics')){
        const dyn=x.runningDynamics;
        const limits={verticalOscillationMm:[0,200],groundContactTimeMs:[0,1200],verticalRatioPct:[0,30],strideLengthMm:[0,3500],groundContactBalancePct:[0,100]};
        if(!obj(dyn)||Object.keys(dyn).some(k=>!own(limits,k))||Object.entries(dyn).some(([k,a])=>!Array.isArray(a)||a.length!==stream.samples.length||a.some(v=>v!==null&&!num(v,limits[k][0],limits[k][1]))))throw fail('stream_invalid','Les dynamiques de course FIT sont invalides.');
      }
      if(own(x,'laps')&&(!Array.isArray(x.laps)||x.laps.length>400||x.laps.some(l=>!obj(l)||Object.keys(l).some(k=>!['number','elapsed','timer','distance','ascent','descent','hr','maxHr','cadence','watts','maxWatts'].includes(k))||!Number.isInteger(l.number)||l.number<1||l.number>400||['elapsed','timer','distance','ascent','descent','hr','maxHr','cadence','watts','maxWatts'].some(k=>l[k]!==null&&l[k]!==undefined&&!num(l[k],k==='hr'||k==='maxHr'?25:0,k==='hr'||k==='maxHr'?250:k==='distance'?1000000:k==='elapsed'||k==='timer'?86400:k==='ascent'||k==='descent'?20000:3000)))))throw fail('stream_invalid','Les tours FIT sont invalides.');
      for(const k of ['sportCode','subSportCode'])if(own(x,k)&&x[k]!==null&&(!Number.isInteger(x[k])||x[k]<0||x[k]>255))throw fail('stream_invalid','La discipline FIT est invalide.');
    }
    if(new TextEncoder().encode(JSON.stringify(stream)).length>MAX_BYTES)throw fail('stream_limit','Les relevés dépassent la limite de 8 Mo.');
    return stream;
  }
  function haversine(a,b){const r=Math.PI/180,h=Math.sin((b.lat-a.lat)*r/2)**2+Math.cos(a.lat*r)*Math.cos(b.lat*r)*Math.sin((b.lon-a.lon)*r/2)**2;return 12742000*Math.asin(Math.sqrt(Math.max(0,Math.min(1,h))));}
  const value=(n,min,max)=>num(n,min,max)?n:null;
  function fromParsed(parsed,hash,{keepGps=false}={}){
    if(!obj(parsed)||!FORMATS.has(parsed.format)||!/^[a-f0-9]{64}$/.test(hash||''))throw fail('stream_invalid','Relis le fichier original avant de conserver ses relevés.');
    let points=Array.isArray(parsed.points)?parsed.points:[];
    if(parsed.zwift26&&parsed.format==='fit'&&!keepGps&&points.some((p,i)=>i&&points[i-1].time===p.time)){
      // Some Zwift record messages share a timestamp. Last valid signal per field wins.
      const merged=[];
      for(const p of points){
        const prev=merged[merged.length-1];
        if(!prev||prev.time!==p.time||!Number.isFinite(p.time))merged.push(p);
        else {
          const last={...p};
          for(const k of ['hr','cad','watts','temp','distance','alt'])if(last[k]==null)last[k]=prev[k];
          merged[merged.length-1]=last;
        }
      }
      points=merged;
    }
    if(points.length<2||points.length>MAX_SAMPLES)throw fail('stream_missing','Le fichier ne contient pas assez de relevés détaillés. Le résumé peut rester conservé.');
    if(points.some(p=>!Number.isFinite(p.time)))throw fail('stream_time_missing','Les horaires du fichier sont incomplets. Le GPS peut être ajouté, mais aucun meilleur temps ne sera inventé.');
    for(let i=1;i<points.length;i++)if(points[i].time<=points[i-1].time)throw fail('stream_time_invalid','Ce fichier comporte des horaires répétés ou désordonnés. Ses relevés ne peuvent pas servir à des calculs de performance fiables.');
    const first=points[0].time,groups=Array.isArray(parsed.groups)?parsed.groups:[],breaks=new Set(groups.filter(g=>g.length).map(g=>g[0]));
    const device=points.some(p=>value(p.distance,0,1000000)!==null);
    const anyGps=points.some(p=>value(p.lat,-90,90)!==null&&value(p.lon,-180,180)!==null);
    const distanceMethod=device?'device':anyGps?'gps':'unavailable';
    let cumulative=0,previous=null,previousGroup=-1;
    const groupMap=new Map();groups.forEach((g,i)=>g.forEach(p=>groupMap.set(p,i)));
    const samples=points.map((p,i)=>{
      const gps=value(p.lat,-90,90)!==null&&value(p.lon,-180,180)!==null;
      const group=groupMap.has(p)?groupMap.get(p):-1;
      let broken=i===0||breaks.has(p)||group!==previousGroup;
      let d=null;
      if(device){d=value(p.distance,0,1000000);if(previous&&(d===null||value(previous.distance,0,1000000)===null||d<previous.distance))broken=true;}
      else if(anyGps&&gps){if(previous&&previous.lat!==null&&previous.lon!==null&&!broken)cumulative+=haversine(previous,p);d=Math.round(cumulative*1000)/1000;}
      if(previous&&(p.time-previous.time>15000))broken=true;
      const row=[(p.time-first)/1000,d,keepGps&&gps?p.lat:null,keepGps&&gps?p.lon:null,value(p.alt,-500,12000),value(p.hr,25,250),value(p.cad,0,300),value(p.watts,0,3000),broken?1:0];
      previous=p;previousGroup=group;return row;
    });
    const fitExtras=parsed.format==='fit'?{...(parsed.zones992?{garminZones992:parsed.zones992}:{}),
      temperatureC:points.map(p=>num(p.temp,-50,80)?p.temp:null),
      laps:Array.isArray(parsed.fitLaps)?parsed.fitLaps.slice(0,400):[],
      sportCode:Number.isInteger(parsed.fitSportCode)?parsed.fitSportCode:null,
      subSportCode:Number.isInteger(parsed.fitSubSportCode)?parsed.fitSubSportCode:null,
      ...(parsed.sport==='course'&&points.some(p=>['verticalOscillationMm','groundContactTimeMs','verticalRatioPct','strideLengthMm','groundContactBalancePct'].some(k=>num(p[k],0,3500)))?{runningDynamics:Object.fromEntries(['verticalOscillationMm','groundContactTimeMs','verticalRatioPct','strideLengthMm','groundContactBalancePct'].map(k=>[k,points.map(p=>typeof p[k]==='number'&&Number.isFinite(p[k])?p[k]:null)]))}:{})
    }:null;
    return validate({schemaVersion:1,fileSha256:hash,format:parsed.format,startTime:new Date(first).toISOString(),columns:[...COLUMNS],samples,distanceMethod,timeMethod:'elapsed',gpsKept:keepGps===true,deviceAttribution:attribution(parsed.deviceAttribution||null),...(fitExtras?{fitExtras}:{})});
  }
  function metadata(session,owner){
    if(!obj(session)||String(session.user_id||'')!==String(owner)||session.source!=='direct_import'||!Number.isSafeInteger(Number(session.id))||Number(session.id)<=0)throw fail('activity_origin','Cette fonction concerne une activité personnelle importée sur ton compte.');
    global.DopamineActivityTracks?.rejectStrava(session);
    const p=session.provenance,f=session.importFormat;
    if(!obj(p)||p.kind!=='original_device_file'||p.originalDeviceFile!==true||p.schemaVersion!==1||!FORMATS.has(f)||p.format!==f||!/^[a-f0-9]{64}$/.test(p.fileSha256||'')||session.importFingerprint!==p.fileSha256||typeof p.confirmedAt!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(p.confirmedAt)||!Number.isFinite(Date.parse(p.confirmedAt)))throw fail('activity_origin','L’origine du fichier personnel n’est pas confirmée.');
    return {id:String(session.id),user_id:String(owner),title:String(session.title||'Mon activité').slice(0,200),date:String(session.date||'').slice(0,10),sport:String(session.sport||'autres'),discipline:String(session.discipline||session.sport||'autres'),source:'direct_import',importPlatform:global.Multi19.brand(session.importPlatform)||'direct_import',indoor:global.Multi19.describe(session).indoor,importFormat:f,importFingerprint:p.fileSha256,provenance:{kind:p.kind,originalDeviceFile:true,format:f,fileSha256:p.fileSha256,confirmedAt:p.confirmedAt,schemaVersion:1},deviceAttribution:attribution(session.deviceAttribution||p.deviceAttribution||null),type:String(session.type||'activity').slice(0,40),activityType:String(session.activityType||'').slice(0,80),coachActivityType:String(session.coachActivityType||'').slice(0,80),is_competition:session.is_competition===true,isCompetition:session.isCompetition===true,eventKind:String(session.eventKind||'').slice(0,50),workoutType:typeof session.workoutType==='number'?session.workoutType:String(session.workoutType||'').slice(0,80)};
  }
  global.DopaminePersonalStreamsCore=Object.freeze({COLUMNS,MAX_SAMPLES,MAX_BYTES,validate,fromParsed,metadata,attribution});
})(window);
export const decode=window.DopamineFitImport.parse, pack=window.DopaminePersonalStreamsCore.fromParsed;
