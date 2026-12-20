package main

/*
#include <stdint.h>
*/
import "C"

import "unsafe"

// API C exportada. Reglas del ABI (ver native/contracts/README.md):
//   - Cadenas de entrada: UTF-8 terminadas en NUL, propiedad de quien llama.
//   - Cadenas de salida: búfer reservado por quien llama (puntero + capacidad); nunca se devuelve memoria de Go.
//   - Resultado: >= 0 es éxito o veredicto; < 0 es un código de error.
//   - Un pánico de Go nunca debe cruzar la frontera: se captura y se devuelve errInternal.

func buffer(out *C.char, capacity C.int) []byte {
	if out == nil || capacity <= 0 {
		return nil
	}
	return unsafe.Slice((*byte)(unsafe.Pointer(out)), int(capacity))
}

//export yujin_abi_version
func yujin_abi_version() C.int {
	return C.int(abiVersion)
}

//export yujin_core_version
func yujin_core_version(out *C.char, capacity C.int) (result C.int) {
	defer func() {
		if recover() != nil {
			result = C.int(errInternal)
		}
	}()
	buf := buffer(out, capacity)
	if buf == nil {
		return C.int(errInvalidArgument)
	}
	if !writeString(buf, coreVersion) {
		return C.int(errBufferTooSmall)
	}
	return C.int(len(coreVersion))
}

//export yujin_payment_token_create
func yujin_payment_token_create(secret *C.char, orderID *C.char, expiresAtMs C.longlong, out *C.char, capacity C.int) (result C.int) {
	defer func() {
		if recover() != nil {
			result = C.int(errInternal)
		}
	}()
	buf := buffer(out, capacity)
	if secret == nil || orderID == nil || buf == nil {
		return C.int(errInvalidArgument)
	}
	return C.int(createInto(C.GoString(secret), C.GoString(orderID), int64(expiresAtMs), buf))
}

//export yujin_payment_token_verify
func yujin_payment_token_verify(secret *C.char, token *C.char, nowMs C.longlong, orderOut *C.char, capacity C.int) (result C.int) {
	defer func() {
		if recover() != nil {
			result = C.int(errInternal)
		}
	}()
	buf := buffer(orderOut, capacity)
	if secret == nil || token == nil || buf == nil {
		return C.int(errInvalidArgument)
	}
	return C.int(verifyInto(C.GoString(secret), C.GoString(token), int64(nowMs), buf))
}

// main es obligatorio para -buildmode=c-shared y no se ejecuta.
func main() {}
