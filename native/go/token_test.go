package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

func readVectors(t *testing.T, name string, target interface{}) {
	t.Helper()
	data, err := os.ReadFile(filepath.Join("..", "contracts", name))
	if err != nil {
		t.Fatalf("no se pudo leer %s: %v", name, err)
	}
	if err := json.Unmarshal(data, target); err != nil {
		t.Fatalf("JSON inválido en %s: %v", name, err)
	}
}

type createCase struct {
	Label       string  `json:"label"`
	Secret      string  `json:"secret"`
	OrderID     string  `json:"orderId"`
	ExpiresAtMs int64   `json:"expiresAtMs"`
	Expected    *string `json:"expected"`
	Error       *string `json:"error"`
}

type verifyExpected struct {
	OK      bool   `json:"ok"`
	OrderID string `json:"orderId"`
	Reason  string `json:"reason"`
}

type verifyCase struct {
	Label    string         `json:"label"`
	Secret   string         `json:"secret"`
	Token    string         `json:"token"`
	Now      int64          `json:"now"`
	Expected verifyExpected `json:"expected"`
}

type tokenVectors struct {
	Create []createCase `json:"create"`
	Verify []verifyCase `json:"verify"`
}

func loadTokenVectors(t *testing.T) tokenVectors {
	var v tokenVectors
	readVectors(t, filepath.Join("vectors", "payment-token.json"), &v)
	if len(v.Create) == 0 || len(v.Verify) == 0 {
		t.Fatal("los vectores de token no pueden estar vacíos")
	}
	return v
}

func TestABICoincideConElContrato(t *testing.T) {
	var abi struct {
		ABI int `json:"abi"`
	}
	readVectors(t, "abi.json", &abi)
	if abi.ABI != abiVersion {
		t.Fatalf("abiVersion=%d pero el contrato dice %d", abiVersion, abi.ABI)
	}
}

func TestCrearTokenCoincideConJS(t *testing.T) {
	for _, c := range loadTokenVectors(t).Create {
		got, err := createToken(c.Secret, c.OrderID, c.ExpiresAtMs)
		if c.Expected == nil {
			if err == nil {
				t.Errorf("%s: se esperaba error y se obtuvo %q", c.Label, got)
			}
			continue
		}
		if err != nil || got != *c.Expected {
			t.Errorf("%s: got %q (%v), want %q", c.Label, got, err, *c.Expected)
		}
	}
}

func TestVerificarTokenCoincideConJS(t *testing.T) {
	reasons := map[string]int{"format": verifyFormat, "signature": verifySignature, "expired": verifyExpired}
	for _, c := range loadTokenVectors(t).Verify {
		code, orderID := verifyToken(c.Secret, c.Token, c.Now)
		if c.Expected.OK {
			if code != verifyOK || orderID != c.Expected.OrderID {
				t.Errorf("%s: got (%d, %q), want ok %q", c.Label, code, orderID, c.Expected.OrderID)
			}
			continue
		}
		if code != reasons[c.Expected.Reason] || orderID != "" {
			t.Errorf("%s: got (%d, %q), want razón %s", c.Label, code, orderID, c.Expected.Reason)
		}
	}
}

func TestCrearIntoCodigosYBufer(t *testing.T) {
	secret := "contract-test-secret-contract-test-secret"
	order := "0b1c2d3e-4f50-4a6b-8c7d-9e0f1a2b3c4d"
	big := make([]byte, 256)
	n := createInto(secret, order, 1900000000000, big)
	want, _ := createToken(secret, order, 1900000000000)
	if n != len(want) || string(big[:n]) != want || big[n] != 0 {
		t.Fatalf("createInto escribió %d bytes (%q), want %q con NUL final", n, big[:n], want)
	}
	if got := createInto(secret, order, 1900000000000, make([]byte, len(want))); got != errBufferTooSmall {
		t.Errorf("sin espacio para el NUL: got %d, want %d", got, errBufferTooSmall)
	}
	if got := createInto(secret, order, 1, nil); got != errInvalidArgument {
		t.Errorf("búfer vacío: got %d, want %d", got, errInvalidArgument)
	}
	if got := createInto("corto", order, 1, big); got != errSecretTooShort {
		t.Errorf("secreto corto: got %d, want %d", got, errSecretTooShort)
	}
}

func TestVerificarIntoCodigosYBufer(t *testing.T) {
	secret := "contract-test-secret-contract-test-secret"
	order := "0b1c2d3e-4f50-4a6b-8c7d-9e0f1a2b3c4d"
	token, _ := createToken(secret, order, 1900000000000)
	out := make([]byte, 37)
	if got := verifyInto(secret, token, 1, out); got != verifyOK || string(out[:36]) != order || out[36] != 0 {
		t.Fatalf("verifyInto: got %d (%q)", got, out)
	}
	if got := verifyInto(secret, token, 1, make([]byte, 36)); got != errBufferTooSmall {
		t.Errorf("sin espacio para el NUL: got %d, want %d", got, errBufferTooSmall)
	}
	if got := verifyInto(secret, token, 1, nil); got != errInvalidArgument {
		t.Errorf("búfer vacío: got %d, want %d", got, errInvalidArgument)
	}
	// Un veredicto negativo no necesita espacio de salida: solo se exige un búfer no vacío.
	if got := verifyInto(secret, token, 1900000000000, make([]byte, 1)); got != verifyExpired {
		t.Errorf("caducado: got %d, want %d", got, verifyExpired)
	}
}

func TestLongitudDelSecretoCuentaUnidadesUTF16(t *testing.T) {
	// "😀" ocupa 2 unidades UTF-16 en JS: 16 emojis = 32 unidades = válido; 15 emojis = 30 = corto.
	emoji := "😀"
	long, short := "", ""
	for i := 0; i < 16; i++ {
		long += emoji
	}
	for i := 0; i < 15; i++ {
		short += emoji
	}
	if secretUnits(long) != 32 || secretUnits(short) != 30 {
		t.Fatalf("secretUnits: long=%d short=%d", secretUnits(long), secretUnits(short))
	}
}
