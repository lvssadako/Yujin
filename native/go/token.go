package main

import (
	"crypto/hmac"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"errors"
	"regexp"
	"strconv"
)

// Contraparte en Go de src/services/payments/paymentToken.js.
// Formato del token: <orderId>.<expMs>.<base64url(HMAC-SHA256(secret, "pay:" + orderId + "." + expMs))>
// El contrato (native/contracts) fija el comportamiento; JS sigue siendo la implementación de referencia.

const (
	// abiVersion debe coincidir con native/contracts/abi.json (lo comprueba una prueba).
	abiVersion  = 1
	coreVersion = "0.1.0"

	// Un secreto válido tiene al menos 32 unidades UTF-16 (así mide JS su `length`).
	minSecretUnits = 32
)

// Resultados de verifyToken, los mismos números que expone la función C.
const (
	verifyOK        = 0
	verifyFormat    = 1
	verifySignature = 2
	verifyExpired   = 3
)

// Códigos de error de las funciones C (negativos para no confundirlos con resultados válidos).
const (
	errInvalidArgument = -1
	errSecretTooShort  = -2
	errBufferTooSmall  = -3
	errInternal        = -9
)

var errSecretShort = errors.New("el secreto debe tener al menos 32 caracteres")

// Equivalente exacto de TOKEN_RE en JS: ^([0-9a-f-]{36})\.(\d{10,13})\.([A-Za-z0-9_-]{43})$
// `$` solo coincide al final del texto (como en JS sin el indicador m); \d es solo ASCII.
var tokenRE = regexp.MustCompile(`^([0-9a-f-]{36})\.([0-9]{10,13})\.([A-Za-z0-9_-]{43})$`)

// secretUnits cuenta unidades UTF-16 para reproducir `secret.length` de JS.
func secretUnits(secret string) int {
	n := 0
	for _, r := range secret {
		if r >= 0x10000 {
			n += 2
		} else {
			n++
		}
	}
	return n
}

func sign(secret, orderID string, exp int64) string {
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte("pay:" + orderID + "." + strconv.FormatInt(exp, 10)))
	return base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
}

// createToken replica createPaymentToken. No valida orderID ni exp: igual que JS, el token
// resultante simplemente no pasaría verifyToken si el formato no es el esperado.
func createToken(secret, orderID string, exp int64) (string, error) {
	if secretUnits(secret) < minSecretUnits {
		return "", errSecretShort
	}
	return orderID + "." + strconv.FormatInt(exp, 10) + "." + sign(secret, orderID, exp), nil
}

// verifyToken replica verifyPaymentToken. Orden de comprobaciones idéntico: formato, firma, caducidad.
func verifyToken(secret, token string, now int64) (int, string) {
	if secretUnits(secret) < minSecretUnits {
		return verifyFormat, ""
	}
	match := tokenRE.FindStringSubmatch(token)
	if match == nil {
		return verifyFormat, ""
	}
	orderID, expRaw, given := match[1], match[2], match[3]
	// \d{10,13} cabe siempre en int64; como en JS (Number(expRaw)) se firma el número normalizado.
	exp, err := strconv.ParseInt(expRaw, 10, 64)
	if err != nil {
		return verifyFormat, ""
	}
	expected := sign(secret, orderID, exp)
	if subtle.ConstantTimeCompare([]byte(expected), []byte(given)) != 1 {
		return verifySignature, ""
	}
	if exp <= now {
		return verifyExpired, ""
	}
	return verifyOK, orderID
}

// writeString copia s más un NUL final en out. Devuelve false si no cabe.
func writeString(out []byte, s string) bool {
	if len(s)+1 > len(out) {
		return false
	}
	copy(out, s)
	out[len(s)] = 0
	return true
}

// createInto es la lógica de yujin_payment_token_create sobre un búfer ya reservado por quien llama.
// Devuelve la longitud escrita (sin el NUL) o un código de error negativo.
func createInto(secret, orderID string, exp int64, out []byte) int {
	if len(out) == 0 {
		return errInvalidArgument
	}
	token, err := createToken(secret, orderID, exp)
	if err != nil {
		return errSecretTooShort
	}
	if !writeString(out, token) {
		return errBufferTooSmall
	}
	return len(token)
}

// verifyInto es la lógica de yujin_payment_token_verify. Devuelve 0..3 (ver verify*) o un error negativo.
// Con verifyOK escribe el identificador de la orden en out.
func verifyInto(secret, token string, now int64, out []byte) int {
	if len(out) == 0 {
		return errInvalidArgument
	}
	code, orderID := verifyToken(secret, token, now)
	if code == verifyOK && !writeString(out, orderID) {
		return errBufferTooSmall
	}
	return code
}
