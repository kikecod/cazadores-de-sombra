"""
CAZADORES DE SOMBRA - Servidor web local.

La simulación se ejecuta en Python (modelo.py); la página web solo dibuja y
anima lo que el modelo calcula. Usa únicamente la biblioteca estándar.

    python3 servidor.py            -> abre http://localhost:8000
    python3 servidor.py --puerto 8080 --no-abrir

API (JSON):
    POST /api/setup         {experimento, prob_llegada, semilla} -> estado inicial
    POST /api/go            {sid, prob_llegada}                  -> una generación
    POST /api/experimentos  {prob_llegada, replicas}             -> resumen
    GET  /api/csv/<nombre>                                       -> último CSV
"""

from __future__ import annotations

import argparse
import json
import threading
import uuid
import webbrowser
from collections import OrderedDict
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from experimentos import ejecutar_experimentos
from modelo import (ENTRADAS, EXPERIMENTOS, NOMBRES_EXPERIMENTO, Plaza,
                    construir_terreno)

RAIZ = Path(__file__).resolve().parent
WEB = RAIZ / "web"
MAX_SESIONES = 32

_sesiones: "OrderedDict[str, Plaza]" = OrderedDict()
_csv: dict[str, str] = {}
_candado = threading.Lock()


def _prob(valor) -> float:
    return min(1.0, max(0.0, float(valor)))


class Manejador(SimpleHTTPRequestHandler):
    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        ".js": "text/javascript",
        ".mjs": "text/javascript",
        ".css": "text/css",
        ".json": "application/json",
        ".svg": "image/svg+xml",
    }

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(WEB), **kwargs)

    def log_request(self, code="-", size="-"):  # solo registra errores
        if str(getattr(code, "value", code)).startswith(("4", "5")):
            super().log_request(code, size)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    # ------------------------------------------------------------------
    def _json(self, datos, estado=HTTPStatus.OK):
        cuerpo = json.dumps(datos, ensure_ascii=False, separators=(",", ":")).encode()
        self.send_response(estado)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(cuerpo)))
        self.end_headers()
        self.wfile.write(cuerpo)

    def _leer_json(self) -> dict:
        largo = int(self.headers.get("Content-Length") or 0)
        if not largo:
            return {}
        return json.loads(self.rfile.read(largo).decode("utf-8"))

    # ------------------------------------------------------------------
    def do_GET(self):
        if self.path.startswith("/api/csv/"):
            nombre = self.path.rsplit("/", 1)[-1]
            texto = _csv.get(nombre)
            if texto is None:
                return self._json({"error": "Primero ejecuta los experimentos"},
                                  HTTPStatus.NOT_FOUND)
            cuerpo = texto.encode("utf-8")
            self.send_response(HTTPStatus.OK)
            self.send_header("Content-Type", "text/csv; charset=utf-8")
            self.send_header("Content-Disposition", f'attachment; filename="{nombre}"')
            self.send_header("Content-Length", str(len(cuerpo)))
            self.end_headers()
            self.wfile.write(cuerpo)
            return
        if self.path == "/api/info":
            return self._json({
                "entradas": [list(e) for e in ENTRADAS],
                "experimentos": [{"id": e, "nombre": NOMBRES_EXPERIMENTO[e],
                                  "terreno": construir_terreno(e)}
                                 for e in EXPERIMENTOS]})
        super().do_GET()

    def do_POST(self):
        try:
            datos = self._leer_json()
            if self.path == "/api/setup":
                return self._setup(datos)
            if self.path == "/api/go":
                return self._go(datos)
            if self.path == "/api/experimentos":
                return self._experimentos(datos)
            self._json({"error": "Ruta desconocida"}, HTTPStatus.NOT_FOUND)
        except (ValueError, KeyError, TypeError, json.JSONDecodeError) as error:
            self._json({"error": str(error)}, HTTPStatus.BAD_REQUEST)

    def _setup(self, datos):
        experimento = str(datos.get("experimento", "2"))
        if experimento not in EXPERIMENTOS:
            raise ValueError(f"Experimento desconocido: {experimento}")
        plaza = Plaza(experimento, _prob(datos.get("prob_llegada", 1.0)),
                      int(datos.get("semilla", 42)))
        sid = uuid.uuid4().hex
        with _candado:
            _sesiones[sid] = plaza
            while len(_sesiones) > MAX_SESIONES:
                _sesiones.popitem(last=False)
        self._json({"sid": sid, "estado": plaza.estado(incluir_mapa=True)})

    def _go(self, datos):
        with _candado:
            plaza = _sesiones.get(str(datos.get("sid")))
            if plaza is None:
                return self._json({"error": "Sesión expirada: inicializa de nuevo"},
                                  HTTPStatus.GONE)
            _sesiones.move_to_end(str(datos.get("sid")))
            if "prob_llegada" in datos:          # el slider se puede mover en marcha
                plaza.prob_llegada = _prob(datos["prob_llegada"])
            generacion = plaza.go()
        if generacion is None:
            return self._json({"fin": True, "estado": plaza.estado()})
        self._json({"fin": False, "generacion": generacion})

    def _experimentos(self, datos):
        prob = _prob(datos.get("prob_llegada", 1.0))
        replicas = max(2, min(100, int(datos.get("replicas", 10))))
        resultado = ejecutar_experimentos(prob, replicas)
        _csv.update(resultado.pop("csv"))
        self._json(resultado)


def main():
    parser = argparse.ArgumentParser(description="Cazadores de Sombra - servidor web")
    parser.add_argument("--puerto", type=int, default=8000)
    parser.add_argument("--no-abrir", action="store_true", help="no abrir el navegador")
    args = parser.parse_args()

    servidor = None
    for puerto in range(args.puerto, args.puerto + 20):
        try:
            servidor = ThreadingHTTPServer(("127.0.0.1", puerto), Manejador)
            break
        except OSError:
            continue
    if servidor is None:
        raise SystemExit("No se encontró un puerto libre.")

    url = f"http://localhost:{servidor.server_address[1]}"
    print(f"\n  Cazadores de Sombra  ·  {url}\n  Ctrl+C para detener.\n")
    if not args.no_abrir:
        threading.Timer(0.6, lambda: webbrowser.open(url)).start()
    try:
        servidor.serve_forever()
    except KeyboardInterrupt:
        print("\nServidor detenido.")
    finally:
        servidor.server_close()


if __name__ == "__main__":
    main()
