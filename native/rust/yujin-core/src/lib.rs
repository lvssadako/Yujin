//! Núcleo puro de Yujin: lógica sin E/S ni dependencias de Node.
//!
//! Es la contraparte en Rust de funciones que hoy viven en JavaScript. La implementación de
//! referencia sigue siendo la de JS; el contrato (native/contracts) fija las entradas, las salidas
//! y los redondeos que ambas deben reproducir exactamente.

pub mod economy;

/// Versión del ABI. Debe coincidir con `native/contracts/abi.json` (lo comprueba una prueba).
pub const ABI_VERSION: u32 = 1;

/// Versión del crate, útil para diagnóstico.
pub const CORE_VERSION: &str = env!("CARGO_PKG_VERSION");
