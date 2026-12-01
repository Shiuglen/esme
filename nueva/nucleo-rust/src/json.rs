//! Parser y serializador RFC 8259 en Rust puro `std` (0 crates externos, 0 `unsafe`).
//! Incluye limite estricto de profundidad (<= 32), limite de tamano (<= 2 MiB),
//! validacion UTF-16 de pares sustitutos y escapes Unicode/control seguros.

use std::fmt;

pub const MAX_JSON_DEPTH: usize = 32;
pub const MAX_JSON_BYTES: usize = 2 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq)]
pub enum JsonValue {
    Null,
    Bool(bool),
    Int(i64),
    Uint(u64),
    Float(f64),
    String(String),
    Array(Vec<JsonValue>),
    Object(Vec<(String, JsonValue)>),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct JsonError {
    pub message: String,
    pub position: usize,
}

impl JsonError {
    fn new(message: impl Into<String>, position: usize) -> Self {
        Self {
            message: message.into(),
            position,
        }
    }
}

impl fmt::Display for JsonError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{} (byte {})", self.message, self.position)
    }
}

impl JsonValue {
    pub fn as_str(&self) -> Option<&str> {
        match self {
            JsonValue::String(s) => Some(s.as_str()),
            _ => None,
        }
    }

    pub fn as_bool(&self) -> Option<bool> {
        match self {
            JsonValue::Bool(b) => Some(*b),
            _ => None,
        }
    }

    pub fn as_f64(&self) -> Option<f64> {
        match self {
            JsonValue::Int(n) => Some(*n as f64),
            JsonValue::Uint(n) => Some(*n as f64),
            JsonValue::Float(n) if n.is_finite() => Some(*n),
            _ => None,
        }
    }

    pub fn as_u64(&self) -> Option<u64> {
        match self {
            JsonValue::Uint(n) => Some(*n),
            JsonValue::Int(n) if *n >= 0 => Some(*n as u64),
            JsonValue::Float(n) if n.is_finite() && *n >= 0.0 && *n <= (u64::MAX as f64) => {
                Some(*n as u64)
            }
            _ => None,
        }
    }

    pub fn as_usize(&self) -> Option<usize> {
        self.as_u64().and_then(|v| usize::try_from(v).ok())
    }

    pub fn as_array(&self) -> Option<&[JsonValue]> {
        match self {
            JsonValue::Array(arr) => Some(arr.as_slice()),
            _ => None,
        }
    }

    pub fn as_object(&self) -> Option<&[(String, JsonValue)]> {
        match self {
            JsonValue::Object(entries) => Some(entries.as_slice()),
            _ => None,
        }
    }

    pub fn get(&self, key: &str) -> Option<&JsonValue> {
        let entries = self.as_object()?;
        entries.iter().rev().find(|(k, _)| k == key).map(|(_, v)| v)
    }

    pub fn to_json_string(&self) -> String {
        let mut out = String::with_capacity(128);
        self.write_to(&mut out);
        out
    }

    fn write_to(&self, out: &mut String) {
        match self {
            JsonValue::Null => out.push_str("null"),
            JsonValue::Bool(true) => out.push_str("true"),
            JsonValue::Bool(false) => out.push_str("false"),
            JsonValue::Int(n) => out.push_str(&n.to_string()),
            JsonValue::Uint(n) => out.push_str(&n.to_string()),
            JsonValue::Float(n) => write_json_f64(*n, out),
            JsonValue::String(s) => write_json_string(s, out),
            JsonValue::Array(arr) => {
                out.push('[');
                for (idx, item) in arr.iter().enumerate() {
                    if idx > 0 {
                        out.push(',');
                    }
                    item.write_to(out);
                }
                out.push(']');
            }
            JsonValue::Object(entries) => {
                out.push('{');
                for (idx, (key, val)) in entries.iter().enumerate() {
                    if idx > 0 {
                        out.push(',');
                    }
                    write_json_string(key, out);
                    out.push(':');
                    val.write_to(out);
                }
                out.push('}');
            }
        }
    }
}

fn write_json_f64(value: f64, out: &mut String) {
    if !value.is_finite() {
        out.push_str("0.0");
        return;
    }
    let normalized = if value == 0.0 { 0.0 } else { value };
    let rendered = normalized.to_string();
    out.push_str(&rendered);
    if !rendered.contains('.') && !rendered.contains('e') && !rendered.contains('E') {
        out.push_str(".0");
    }
}

pub fn write_json_string(s: &str, out: &mut String) {
    out.push('"');
    for ch in s.chars() {
        match ch {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\u{0008}' => out.push_str("\\b"),
            '\u{000C}' => out.push_str("\\f"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            '\u{2028}' => out.push_str("\\u2028"),
            '\u{2029}' => out.push_str("\\u2029"),
            c if (c as u32) < 0x20 => {
                let code = c as u32;
                out.push_str("\\u00");
                out.push(hex_nibble((code >> 4) & 0xF));
                out.push(hex_nibble(code & 0xF));
            }
            c => out.push(c),
        }
    }
    out.push('"');
}

fn hex_nibble(n: u32) -> char {
    match n {
        0..=9 => (b'0' + (n as u8)) as char,
        10..=15 => (b'a' + ((n - 10) as u8)) as char,
        _ => '0',
    }
}

pub fn parse(input: &str) -> Result<JsonValue, JsonError> {
    parse_with_depth_limit(input, MAX_JSON_DEPTH)
}

pub fn parse_with_depth_limit(input: &str, max_depth: usize) -> Result<JsonValue, JsonError> {
    if input.len() > MAX_JSON_BYTES {
        return Err(JsonError::new(
            "entrada JSON excede el limite de 2 MiB",
            MAX_JSON_BYTES,
        ));
    }
    let mut parser = Parser {
        src: input,
        bytes: input.as_bytes(),
        pos: 0,
        max_depth,
    };
    parser.skip_ws();
    if parser.pos >= parser.bytes.len() {
        return Err(JsonError::new("entrada JSON vacia", parser.pos));
    }
    let value = parser.parse_value(0)?;
    parser.skip_ws();
    if parser.pos != parser.bytes.len() {
        return Err(JsonError::new(
            "caracteres sobrantes tras el valor JSON",
            parser.pos,
        ));
    }
    Ok(value)
}

struct Parser<'a> {
    src: &'a str,
    bytes: &'a [u8],
    pos: usize,
    max_depth: usize,
}

impl<'a> Parser<'a> {
    fn peek(&self) -> Option<u8> {
        self.bytes.get(self.pos).copied()
    }

    fn skip_ws(&mut self) {
        while let Some(b) = self.peek() {
            match b {
                b' ' | b'\t' | b'\n' | b'\r' => self.pos += 1,
                _ => break,
            }
        }
    }

    fn parse_value(&mut self, depth: usize) -> Result<JsonValue, JsonError> {
        self.skip_ws();
        let b = self
            .peek()
            .ok_or_else(|| JsonError::new("fin inesperado de entrada JSON", self.pos))?;
        match b {
            b'{' => self.parse_object(depth + 1),
            b'[' => self.parse_array(depth + 1),
            b'"' => self.parse_string().map(JsonValue::String),
            b't' => self.parse_literal(b"true", JsonValue::Bool(true)),
            b'f' => self.parse_literal(b"false", JsonValue::Bool(false)),
            b'n' => self.parse_literal(b"null", JsonValue::Null),
            b'-' | b'0'..=b'9' => self.parse_number(),
            _ => Err(JsonError::new("token JSON inesperado", self.pos)),
        }
    }

    fn parse_literal(&mut self, expected: &[u8], val: JsonValue) -> Result<JsonValue, JsonError> {
        let start = self.pos;
        if self.bytes.get(start..start + expected.len()) == Some(expected) {
            self.pos += expected.len();
            Ok(val)
        } else {
            Err(JsonError::new("literal JSON invalido", start))
        }
    }

    fn parse_object(&mut self, next_depth: usize) -> Result<JsonValue, JsonError> {
        if next_depth > self.max_depth {
            return Err(JsonError::new(
                "profundidad maxima JSON excedida",
                self.pos,
            ));
        }
        self.pos += 1; // '{'
        self.skip_ws();
        let mut entries = Vec::new();
        if self.peek() == Some(b'}') {
            self.pos += 1;
            return Ok(JsonValue::Object(entries));
        }
        loop {
            self.skip_ws();
            if self.peek() != Some(b'"') {
                return Err(JsonError::new(
                    "se esperaba clave de cadena en objeto JSON",
                    self.pos,
                ));
            }
            let key = self.parse_string()?;
            self.skip_ws();
            if self.peek() != Some(b':') {
                return Err(JsonError::new(
                    "se esperaba ':' tras la clave en objeto JSON",
                    self.pos,
                ));
            }
            self.pos += 1;
            let value = self.parse_value(next_depth)?;
            entries.push((key, value));
            self.skip_ws();
            match self.peek() {
                Some(b',') => {
                    self.pos += 1;
                }
                Some(b'}') => {
                    self.pos += 1;
                    return Ok(JsonValue::Object(entries));
                }
                _ => {
                    return Err(JsonError::new(
                        "se esperaba ',' o '}' en objeto JSON",
                        self.pos,
                    ));
                }
            }
        }
    }

    fn parse_array(&mut self, next_depth: usize) -> Result<JsonValue, JsonError> {
        if next_depth > self.max_depth {
            return Err(JsonError::new(
                "profundidad maxima JSON excedida",
                self.pos,
            ));
        }
        self.pos += 1; // '['
        self.skip_ws();
        let mut items = Vec::new();
        if self.peek() == Some(b']') {
            self.pos += 1;
            return Ok(JsonValue::Array(items));
        }
        loop {
            let value = self.parse_value(next_depth)?;
            items.push(value);
            self.skip_ws();
            match self.peek() {
                Some(b',') => {
                    self.pos += 1;
                }
                Some(b']') => {
                    self.pos += 1;
                    return Ok(JsonValue::Array(items));
                }
                _ => {
                    return Err(JsonError::new(
                        "se esperaba ',' o ']' en arreglo JSON",
                        self.pos,
                    ));
                }
            }
        }
    }

    fn parse_string(&mut self) -> Result<String, JsonError> {
        let quote_pos = self.pos;
        if self.peek() != Some(b'"') {
            return Err(JsonError::new("se esperaba '\"'", quote_pos));
        }
        self.pos += 1;
        let mut out = String::new();
        let mut chunk_start = self.pos;

        while self.pos < self.bytes.len() {
            let b = self.bytes[self.pos];
            if b == b'"' {
                out.push_str(&self.src[chunk_start..self.pos]);
                self.pos += 1;
                return Ok(out);
            }
            if b == b'\\' {
                out.push_str(&self.src[chunk_start..self.pos]);
                self.pos += 1;
                let esc = self
                    .peek()
                    .ok_or_else(|| JsonError::new("escape incompleto en cadena JSON", self.pos))?;
                self.pos += 1;
                match esc {
                    b'"' => out.push('"'),
                    b'\\' => out.push('\\'),
                    b'/' => out.push('/'),
                    b'b' => out.push('\u{0008}'),
                    b'f' => out.push('\u{000C}'),
                    b'n' => out.push('\n'),
                    b'r' => out.push('\r'),
                    b't' => out.push('\t'),
                    b'u' => {
                        let code = self.parse_hex4()?;
                        if (0xD800..=0xDBFF).contains(&code) {
                            // Par sustituto UTF-16 alto: debe seguir \uDC00..=DFFF
                            if self.bytes.get(self.pos..self.pos + 2) != Some(b"\\u") {
                                return Err(JsonError::new(
                                    "sustituto alto UTF-16 sin par bajo",
                                    self.pos,
                                ));
                            }
                            self.pos += 2;
                            let low = self.parse_hex4()?;
                            if !(0xDC00..=0xDFFF).contains(&low) {
                                return Err(JsonError::new(
                                    "sustituto bajo UTF-16 invalido",
                                    self.pos,
                                ));
                            }
                            let combined =
                                0x10000 + (((code as u32 - 0xD800) << 10) | (low as u32 - 0xDC00));
                            let ch = char::from_u32(combined).ok_or_else(|| {
                                JsonError::new("punto de codigo Unicode invalido", self.pos)
                            })?;
                            out.push(ch);
                        } else if (0xDC00..=0xDFFF).contains(&code) {
                            return Err(JsonError::new(
                                "sustituto bajo UTF-16 huerfano",
                                self.pos,
                            ));
                        } else {
                            let ch = char::from_u32(code as u32).ok_or_else(|| {
                                JsonError::new("punto de codigo Unicode invalido", self.pos)
                            })?;
                            out.push(ch);
                        }
                    }
                    _ => {
                        return Err(JsonError::new("secuencia de escape JSON invalida", self.pos - 1));
                    }
                }
                chunk_start = self.pos;
            } else if b < 0x20 {
                return Err(JsonError::new(
                    "caracter de control sin escapar en cadena JSON",
                    self.pos,
                ));
            } else {
                self.pos += 1;
            }
        }
        Err(JsonError::new("cadena JSON sin cerrar", quote_pos))
    }

    fn parse_hex4(&mut self) -> Result<u16, JsonError> {
        let start = self.pos;
        if self.pos + 4 > self.bytes.len() {
            return Err(JsonError::new("escape \\uXXXX incompleto", start));
        }
        let mut val: u16 = 0;
        for i in 0..4 {
            let b = self.bytes[self.pos + i];
            let digit = match b {
                b'0'..=b'9' => (b - b'0') as u16,
                b'a'..=b'f' => (b - b'a' + 10) as u16,
                b'A'..=b'F' => (b - b'A' + 10) as u16,
                _ => return Err(JsonError::new("digito hexadecimal invalido en \\uXXXX", start + i)),
            };
            val = (val << 4) | digit;
        }
        self.pos += 4;
        Ok(val)
    }

    fn parse_number(&mut self) -> Result<JsonValue, JsonError> {
        let start = self.pos;
        let negative = if self.peek() == Some(b'-') {
            self.pos += 1;
            true
        } else {
            false
        };

        match self.peek() {
            Some(b'0') => {
                self.pos += 1;
                if matches!(self.peek(), Some(b'0'..=b'9')) {
                    return Err(JsonError::new("cero a la izquierda no permitido en JSON", self.pos));
                }
            }
            Some(b'1'..=b'9') => {
                self.pos += 1;
                while matches!(self.peek(), Some(b'0'..=b'9')) {
                    self.pos += 1;
                }
            }
            _ => {
                return Err(JsonError::new("digito esperado en numero JSON", self.pos));
            }
        }

        let mut is_float = false;
        if self.peek() == Some(b'.') {
            is_float = true;
            self.pos += 1;
            if !matches!(self.peek(), Some(b'0'..=b'9')) {
                return Err(JsonError::new("digito esperado tras punto decimal", self.pos));
            }
            while matches!(self.peek(), Some(b'0'..=b'9')) {
                self.pos += 1;
            }
        }

        if matches!(self.peek(), Some(b'e' | b'E')) {
            is_float = true;
            self.pos += 1;
            if matches!(self.peek(), Some(b'+' | b'-')) {
                self.pos += 1;
            }
            if !matches!(self.peek(), Some(b'0'..=b'9')) {
                return Err(JsonError::new("digito esperado en exponente numerico", self.pos));
            }
            while matches!(self.peek(), Some(b'0'..=b'9')) {
                self.pos += 1;
            }
        }

        let raw = &self.src[start..self.pos];
        if !is_float {
            if negative {
                if let Ok(n) = raw.parse::<i64>() {
                    return Ok(JsonValue::Int(n));
                }
            } else if let Ok(n) = raw.parse::<u64>() {
                return Ok(JsonValue::Uint(n));
            }
        }

        let parsed = raw
            .parse::<f64>()
            .map_err(|_| JsonError::new("numero JSON fuera de rango", start))?;
        if !parsed.is_finite() {
            return Err(JsonError::new("numero JSON infinito no permitido", start));
        }
        Ok(JsonValue::Float(parsed))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn json_roundtrip_unicode_y_controles() {
        let original = JsonValue::Object(vec![
            ("saludo".into(), JsonValue::String("¡Hola \u{1F680} Esme!\n\t\"\\\u{0007}".into())),
            ("entero".into(), JsonValue::Uint(42)),
            ("negativo".into(), JsonValue::Int(-17)),
            ("flotante".into(), JsonValue::Float(12.345)),
            ("activo".into(), JsonValue::Bool(true)),
            ("nulo".into(), JsonValue::Null),
            ("lista".into(), JsonValue::Array(vec![JsonValue::Uint(1), JsonValue::Float(2.5)])),
        ]);
        let serialized = original.to_json_string();
        assert!(serialized.contains("\\u0007"));
        let reparsed = parse(&serialized).expect("roundtrip debe parsear");
        assert_eq!(original, reparsed);
    }

    #[test]
    fn json_pares_sustitutos_utf16() {
        let parsed = parse(r#"{"cohete":"\uD83D\uDE80","espanol":"Espa\u00F1a"}"#)
            .expect("UTF-16 surrogate pair valido");
        assert_eq!(parsed.get("cohete").and_then(JsonValue::as_str), Some("🚀"));
        assert_eq!(parsed.get("espanol").and_then(JsonValue::as_str), Some("España"));
        assert!(parse(r#""\uD83D""#).is_err());
        assert!(parse(r#""\uDE80""#).is_err());
    }

    #[test]
    fn json_limite_profundidad_32() {
        let ok_depth = "[".repeat(32) + &"]".repeat(32);
        assert!(parse(&ok_depth).is_ok());

        let too_deep = "[".repeat(33) + &"]".repeat(33);
        let err = parse(&too_deep).unwrap_err();
        assert!(err.message.contains("profundidad"));

        let deep_obj = "{\"a\":".repeat(33) + "1" + &"}".repeat(33);
        assert!(parse(&deep_obj).is_err());
    }

    #[test]
    fn json_fuzzing_entradas_malformadas_sin_panic() {
        let casos = [
            "",
            "   \n\t ",
            "{",
            "}",
            "[",
            "]",
            r#"{"a":}"#,
            r#"{"a":1,}"#,
            r#"[1,2,]"#,
            r#"{"a": 01}"#,
            r#"{"a": .5}"#,
            r#"{"a": 1.}"#,
            r#"{"a": -}"#,
            r#"{"a": 1e}"#,
            r#"{"a": NaN}"#,
            r#"{"a": Infinity}"#,
            r#"{"a": 'simple'}"#,
            "\"salto\nlinea\"",
            "\"escape\\x\"",
            "\"\\u123\"",
            "\"\\u123G\"",
            r#"{"a":1} basura"#,
            "truefalse",
            "nul",
            &"[".repeat(500),
            &"{\"k\":".repeat(200),
        ];
        for caso in casos {
            assert!(parse(caso).is_err(), "debe rechazar JSON invalido: {caso:?}");
        }
    }

    #[test]
    fn json_nan_e_infinito_se_serializan_seguros() {
        let obj = JsonValue::Object(vec![
            ("nan".into(), JsonValue::Float(f64::NAN)),
            ("inf".into(), JsonValue::Float(f64::INFINITY)),
            ("neg_zero".into(), JsonValue::Float(-0.0)),
        ]);
        let s = obj.to_json_string();
        assert_eq!(s, r#"{"nan":0.0,"inf":0.0,"neg_zero":0.0}"#);
        assert!(parse(&s).is_ok());
    }
}
