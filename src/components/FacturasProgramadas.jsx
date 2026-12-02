import React, { useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import {
  faPen,
  faEye,
  faPlus,
  faTrash,
  faTimes,
  faEnvelope,
  faClock,
  faFileInvoiceDollar,
  faChevronRight,
  faSearch,
} from '@fortawesome/free-solid-svg-icons';
import { API_URL } from '../api/config';
import { formatFecha } from '../utils/date';

// Vista PREVIA (solo interfaz). Todavía no hay cron, endpoint ni persistencia:
// la secuencia vive en el estado local y se pierde al recargar.

const DIAS_VENCIMIENTO = 7; // mismo default que usa el backend al generar facturas

const PASO_FACTURA = {
  id: 'factura',
  tipo: 'factura',
  dias: 0,
  asunto: 'Factura Nº {numero} - LionSeg',
  mensaje:
    'Estimado/a {nombre},\n\n' +
    'Adjunto encontrará su factura correspondiente a {mes}.\n\n' +
    '{servicios}\n\n' +
    'Monto total: {total}\n' +
    'Fecha de vencimiento: {vencimiento}\n\n' +
    'Para realizar el pago, puede utilizar cualquiera de los métodos detallados en la factura.\n' +
    'Si tiene alguna pregunta, no dude en contactarnos.\n\n' +
    'LionSeg - Sistemas de Seguridad',
};

const PLANTILLA_SEGUIMIENTO = {
  tipo: 'seguimiento',
  asunto: 'Recordatorio: Factura Nº {numero} pendiente de pago',
  mensaje:
    'Estimado/a {nombre},\n\n' +
    'Le recordamos que su factura de {mes} por {total} vence el {vencimiento}.\n\n' +
    'Si ya realizó el pago, por favor ignore este mensaje.\n\n' +
    'LionSeg - Sistemas de Seguridad',
};

const SECUENCIA_INICIAL = [PASO_FACTURA, { ...PLANTILLA_SEGUIMIENTO, id: 'seg-1', dias: 3 }];

const VARIABLES = ['{nombre}', '{mes}', '{servicios}', '{total}', '{vencimiento}', '{numero}'];

const proximoPrimeroDeMes = (hoy = new Date()) =>
  new Date(hoy.getFullYear(), hoy.getMonth() + 1, 1);

const sumarDias = (fecha, dias) => {
  const d = new Date(fecha);
  d.setDate(d.getDate() + Number(dias || 0));
  return d;
};

// El ciclo se cargó a mano: 'mensual', 'Mensual', 'MENSUAL', 'Mensual ' o vacío.
const normalizarCiclo = (ciclo) => (ciclo || '').trim().toLowerCase() || 'mensual';

// --- Facturación del mes en curso (misma regla que el backend) ---
const TIME_ZONE = 'America/Argentina/Buenos_Aires';

// 'YYYY-MM' del mes en hora argentina.
const periodoDe = (fecha) => {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(fecha);
  const get = (tipo) => partes.find((p) => p.type === tipo).value;
  return `${get('year')}-${get('month')}`;
};

// Cuenta como facturada en el mes si la hizo el cron para ese período, o si
// se generó a mano (botón "Enviar Factura") durante ese mes.
const esDelPeriodo = (factura, periodo) => {
  if (factura.periodo) return factura.periodo === periodo;
  return Boolean(factura.registrationDate) && periodoDe(new Date(factura.registrationDate)) === periodo;
};

const ESTADO_WHATSAPP = {
  accepted: { texto: 'WhatsApp enviando', clase: 'text-gray-500' },
  sent: { texto: 'WhatsApp enviado', clase: 'text-gray-600' },
  delivered: { texto: 'WhatsApp entregado', clase: 'text-green-700' },
  read: { texto: 'WhatsApp leído', clase: 'text-green-700' },
  failed: { texto: 'WhatsApp falló', clase: 'text-red-600' },
};

const normalizarTexto = (t) =>
  (t || '').toString().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

const formatMonto = (monto) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS' }).format(monto);

const nombreMes = (fecha) =>
  fecha.toLocaleDateString('es-AR', { month: 'long', year: 'numeric' });

const renderPlantilla = (texto, factura, fechaEnvio) => {
  const servicios = factura.servicios
    .map((s) => `• ${s.producto || 'Servicio'}: ${formatMonto(Number(s.price) || 0)}`)
    .join('\n');
  const valores = {
    '{nombre}': factura.nombre || 'Cliente',
    '{mes}': nombreMes(fechaEnvio),
    '{servicios}': servicios,
    '{total}': formatMonto(factura.total),
    '{vencimiento}': formatFecha(sumarDias(fechaEnvio, DIAS_VENCIMIENTO)),
    '{numero}': 'XXXX',
  };
  return Object.entries(valores).reduce((acc, [k, v]) => acc.split(k).join(v), texto);
};

const etiquetaPaso = (paso, index) =>
  paso.tipo === 'factura' ? 'Envío de factura' : `Seguimiento ${index}`;

// ---------- Editor de secuencia ----------

const EditorSecuencia = ({ secuencia, setSecuencia, fechaEnvio }) => {
  const actualizar = (id, campo, valor) =>
    setSecuencia((prev) => prev.map((p) => (p.id === id ? { ...p, [campo]: valor } : p)));

  const agregar = () => {
    const ultimoDia = Math.max(...secuencia.map((p) => Number(p.dias) || 0));
    const id = `seg-${Date.now()}`;
    setSecuencia((prev) => [...prev, { ...PLANTILLA_SEGUIMIENTO, id, dias: ultimoDia + 3 }]);
    return id;
  };

  const eliminar = (id) => setSecuencia((prev) => prev.filter((p) => p.id !== id));

  // Pasos desplegados. Arrancan todos cerrados; uno recién agregado se abre solo.
  const [abiertos, setAbiertos] = useState(() => new Set());
  const toggle = (id) =>
    setAbiertos((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const agregarYAbrir = () => {
    const id = agregar();
    setAbiertos((prev) => new Set(prev).add(id));
  };

  const ordenada = [...secuencia].sort((a, b) => a.dias - b.dias);

  return (
    <div className="bg-white rounded-lg shadow p-5 mb-6">
      <div className="flex items-center justify-between mb-4">
        <div>
          <h2 className="text-lg font-semibold text-gray-800">Secuencia de envío</h2>
          <p className="text-xs text-gray-500">
            Variables disponibles: {VARIABLES.join(' ')}
          </p>
        </div>
        <button
          onClick={agregarYAbrir}
          className="flex items-center px-3 py-2 bg-indigo-600 text-white text-sm rounded hover:bg-indigo-700"
        >
          <FontAwesomeIcon icon={faPlus} className="mr-2" />
          Agregar seguimiento
        </button>
      </div>

      <ol className="relative border-l-2 border-indigo-200 ml-3 space-y-4">
        {ordenada.map((paso) => {
          const nroSeguimiento = ordenada.filter((p) => p.tipo === 'seguimiento').indexOf(paso) + 1;
          const esFactura = paso.tipo === 'factura';
          return (
            <li key={paso.id} className="ml-6">
              <span
                className={`absolute -left-3 flex items-center justify-center w-6 h-6 rounded-full text-white text-xs ${
                  esFactura ? 'bg-indigo-600' : 'bg-amber-500'
                }`}
              >
                <FontAwesomeIcon icon={esFactura ? faFileInvoiceDollar : faClock} />
              </span>
              <div className="border border-gray-200 rounded-lg overflow-hidden">
                {/* Cabecera clickeable: resumen del paso */}
                <div className="flex items-center gap-3 px-4 py-3 bg-gray-50">
                  <button
                    onClick={() => toggle(paso.id)}
                    className="flex flex-1 items-center gap-3 text-left min-w-0"
                    aria-expanded={abiertos.has(paso.id)}
                  >
                    <FontAwesomeIcon
                      icon={faChevronRight}
                      className={`text-gray-400 text-xs transition-transform duration-200 ${
                        abiertos.has(paso.id) ? 'rotate-90' : ''
                      }`}
                    />
                    <span className="font-medium text-gray-800 whitespace-nowrap">
                      {etiquetaPaso(paso, nroSeguimiento)}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-xs whitespace-nowrap ${
                        esFactura ? 'bg-indigo-100 text-indigo-700' : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {esFactura ? 'Día 1' : `+${paso.dias} días`} · {formatFecha(sumarDias(fechaEnvio, paso.dias))}
                    </span>
                    <span className="text-sm text-gray-500 truncate">{paso.asunto}</span>
                  </button>
                  {!esFactura && (
                    <button
                      onClick={() => eliminar(paso.id)}
                      className="text-gray-400 hover:text-red-600"
                      title="Eliminar seguimiento"
                    >
                      <FontAwesomeIcon icon={faTrash} />
                    </button>
                  )}
                </div>

                {abiertos.has(paso.id) && (
                <div className="p-4 border-t border-gray-200">
                {!esFactura && (
                  <label className="flex items-center text-sm text-gray-600 mb-3">
                    Enviar
                    <input
                      type="number"
                      min="1"
                      value={paso.dias}
                      onChange={(e) => actualizar(paso.id, 'dias', Number(e.target.value))}
                      className="w-16 mx-2 px-2 py-1 border border-gray-300 rounded text-sm"
                    />
                    días después de la factura
                  </label>
                )}
                <input
                  type="text"
                  value={paso.asunto}
                  onChange={(e) => actualizar(paso.id, 'asunto', e.target.value)}
                  className="w-full mb-2 px-3 py-2 border border-gray-300 rounded text-sm"
                  placeholder="Asunto"
                />
                <textarea
                  rows={4}
                  value={paso.mensaje}
                  onChange={(e) => actualizar(paso.id, 'mensaje', e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded text-sm font-mono"
                />
                </div>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
};

// ---------- Modal de vista previa ----------

const ModalMensajes = ({ factura, secuencia, fechaEnvio, onClose }) => {
  const ordenada = [...secuencia].sort((a, b) => a.dias - b.dias);
  const [activo, setActivo] = useState(ordenada[0]?.id);
  const paso = ordenada.find((p) => p.id === activo) || ordenada[0];
  const nroSeguimiento = ordenada.filter((p) => p.tipo === 'seguimiento').indexOf(paso) + 1;

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-lg shadow-xl w-full max-w-2xl max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b">
          <div>
            <h3 className="text-lg font-semibold text-gray-800">Mensajes para {factura.nombre}</h3>
            <p className="text-xs text-gray-500">{factura.email || 'Sin email cargado'}</p>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-700">
            <FontAwesomeIcon icon={faTimes} size="lg" />
          </button>
        </div>

        <div className="flex border-b overflow-x-auto">
          {ordenada.map((p) => {
            const n = ordenada.filter((x) => x.tipo === 'seguimiento').indexOf(p) + 1;
            return (
              <button
                key={p.id}
                onClick={() => setActivo(p.id)}
                className={`px-4 py-3 text-sm whitespace-nowrap ${
                  p.id === paso.id
                    ? 'border-b-2 border-indigo-500 text-indigo-600 font-medium'
                    : 'text-gray-500 hover:text-gray-700'
                }`}
              >
                {etiquetaPaso(p, n)}
                <span className="ml-2 text-xs text-gray-400">{formatFecha(sumarDias(fechaEnvio, p.dias))}</span>
              </button>
            );
          })}
        </div>

        <div className="p-5 overflow-y-auto">
          <div className="text-xs text-gray-500 mb-1">
            {etiquetaPaso(paso, nroSeguimiento)} · se envía el {formatFecha(sumarDias(fechaEnvio, paso.dias))}
          </div>
          <div className="border rounded-lg">
            <div className="px-4 py-2 bg-gray-50 border-b text-sm">
              <div><span className="text-gray-500">Para:</span> {factura.email || '—'}</div>
              <div>
                <span className="text-gray-500">Asunto:</span>{' '}
                <span className="font-medium">{renderPlantilla(paso.asunto, factura, fechaEnvio)}</span>
              </div>
            </div>
            <pre className="px-4 py-4 text-sm text-gray-800 whitespace-pre-wrap font-sans">
              {renderPlantilla(paso.mensaje, factura, fechaEnvio)}
            </pre>
            {paso.tipo === 'factura' && (
              <div className="px-4 pb-4">
                <span className="inline-flex items-center px-3 py-2 bg-indigo-50 text-indigo-700 rounded text-sm">
                  <FontAwesomeIcon icon={faFileInvoiceDollar} className="mr-2" />
                  factura-XXXX.pdf (adjunto)
                </span>
              </div>
            )}
          </div>
        </div>

        <div className="px-5 py-3 border-t flex justify-end">
          <button onClick={onClose} className="px-4 py-2 bg-gray-200 text-gray-800 rounded hover:bg-gray-300 text-sm">
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
};

// ---------- Página ----------

const FacturasProgramadas = () => {
  const navigate = useNavigate();
  const [clientes, setClientes] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [secuencia, setSecuencia] = useState(SECUENCIA_INICIAL);
  const [preview, setPreview] = useState(null);
  const [busqueda, setBusqueda] = useState('');
  const [filtroMes, setFiltroMes] = useState('todas'); // 'todas' | 'facturadas' | 'pendientes'

  useEffect(() => {
    const fetchClientes = async () => {
      try {
        const { data } = await axios.get(`${API_URL}/api/clientes`);
        setClientes(Array.isArray(data) ? data : []);
      } catch (err) {
        console.error('Error al obtener clientes:', err);
        setError('No se pudieron cargar los clientes');
      } finally {
        setIsLoading(false);
      }
    };
    fetchClientes();
  }, []);

  const fechaEnvio = useMemo(() => proximoPrimeroDeMes(), []);
  const periodoActual = useMemo(() => periodoDe(new Date()), []);
  const nombreMesActual = useMemo(
    () => new Date().toLocaleDateString('es-AR', { timeZone: TIME_ZONE, month: 'long' }),
    []
  );
  const seguimientos = [...secuencia].filter((p) => p.tipo === 'seguimiento').sort((a, b) => a.dias - b.dias);

  const programadas = useMemo(
    () =>
      clientes
        .filter((c) => c.state !== 'inactivo' && (c.services || []).length > 0)
        .map((c) => {
          const servicios = c.services.map((s) => ({ ...s, ciclo: normalizarCiclo(s.invoiceCycle) }));
          // La más reciente del mes, si hay más de una.
          const delMes = (c.invoiceLinks || [])
            .filter((f) => esDelPeriodo(f, periodoActual))
            .sort((a, b) => new Date(b.registrationDate || 0) - new Date(a.registrationDate || 0))[0];
          return {
            id: c._id,
            nombre: c.name,
            email: c.email,
            servicios,
            total: servicios.reduce((acc, s) => acc + (Number(s.price) || 0), 0),
            tieneCicloNoMensual: servicios.some((s) => s.ciclo !== 'mensual'),
            facturaMes: delMes
              ? {
                  fecha: delMes.registrationDate,
                  total: delMes.total,
                  origen: delMes.periodo ? 'Automática' : 'Manual',
                  pagada: delMes.state === 'paid',
                  whatsapp: delMes.whatsapp?.status,
                }
              : null,
          };
        })
        .sort((a, b) => (a.nombre || '').localeCompare(b.nombre || '')),
    [clientes, periodoActual]
  );

  const facturadasMes = programadas.filter((f) => f.facturaMes).length;

  // Busca por nombre, email o producto, sin importar mayúsculas ni tildes.
  const filtradas = useMemo(() => {
    const q = normalizarTexto(busqueda.trim());
    return programadas.filter((f) => {
      if (filtroMes === 'facturadas' && !f.facturaMes) return false;
      if (filtroMes === 'pendientes' && f.facturaMes) return false;
      if (!q) return true;
      return [f.nombre, f.email, ...f.servicios.map((s) => s.producto)].some((campo) =>
        normalizarTexto(campo).includes(q)
      );
    });
  }, [programadas, busqueda, filtroMes]);

  const irAEditar = (clientId) => navigate(`/clients/${clientId}?tab=services&edit=1`);

  return (
    <div className="p-6">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-800">Facturas programadas</h1>
        <p className="text-sm text-gray-600 mt-1">
          Vista previa — el envío automático todavía no está activo y los cambios en la secuencia no se guardan.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-6">
        <div className="bg-white rounded-lg shadow p-4">
          <h3 className="text-sm font-medium text-gray-500 first-letter:uppercase">
            Facturadas en {nombreMesActual}
          </h3>
          <p className="text-xl font-bold text-gray-800">
            {facturadasMes} <span className="text-sm font-normal text-gray-500">de {programadas.length}</span>
          </p>
        </div>
        <div className="bg-white rounded-lg shadow p-4">
          <h3 className="text-sm font-medium text-gray-500">Próximo envío</h3>
          <p className="text-xl font-bold text-gray-800">{formatFecha(fechaEnvio)}</p>
        </div>
        <div className="bg-white rounded-lg shadow p-4">
          <h3 className="text-sm font-medium text-gray-500">Seguimientos</h3>
          <p className="text-xl font-bold text-gray-800">
            {seguimientos.length === 0 ? 'Ninguno' : seguimientos.map((s) => `+${s.dias}d`).join(' · ')}
          </p>
        </div>
        <div className="bg-white rounded-lg shadow p-4">
          <h3 className="text-sm font-medium text-gray-500">Facturas a enviar</h3>
          <p className="text-xl font-bold text-gray-800">{programadas.length}</p>
        </div>
      </div>

      <EditorSecuencia secuencia={secuencia} setSecuencia={setSecuencia} fechaEnvio={fechaEnvio} />

      {error && <div className="mb-4 p-3 bg-red-100 text-red-700 rounded">{error}</div>}

      <div className="flex flex-wrap items-center gap-3 mb-4">
        <div className="relative flex-1 min-w-[240px] max-w-md">
          <FontAwesomeIcon
            icon={faSearch}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm"
          />
          <input
            type="text"
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Buscar cliente, email o servicio..."
            className="w-full pl-9 pr-9 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
          {busqueda && (
            <button
              onClick={() => setBusqueda('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700"
              title="Limpiar búsqueda"
            >
              <FontAwesomeIcon icon={faTimes} />
            </button>
          )}
        </div>
        <div className="flex rounded-lg border border-gray-300 overflow-hidden text-sm">
          {[
            ['todas', 'Todas'],
            ['facturadas', `Facturadas en ${nombreMesActual}`],
            ['pendientes', 'Pendientes'],
          ].map(([valor, etiqueta]) => (
            <button
              key={valor}
              onClick={() => setFiltroMes(valor)}
              className={`px-3 py-2 ${
                filtroMes === valor ? 'bg-indigo-600 text-white' : 'bg-white text-gray-700 hover:bg-gray-50'
              }`}
            >
              {etiqueta}
            </button>
          ))}
        </div>
        {(busqueda || filtroMes !== 'todas') && (
          <span className="text-sm text-gray-500">
            {filtradas.length} de {programadas.length} clientes
          </span>
        )}
      </div>

      <div className="bg-white rounded-lg shadow overflow-x-auto">
        <table className="min-w-full divide-y divide-gray-200">
          <thead className="bg-gray-50">
            <tr>
              <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Cliente</th>
              <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Este mes</th>
              <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Servicios</th>
              <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Envíos</th>
              <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase">Total</th>
              <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Estado</th>
              <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase">Acciones</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-200">
            {isLoading ? (
              <tr>
                <td colSpan="7" className="px-4 py-6 text-center text-gray-500">Cargando...</td>
              </tr>
            ) : filtradas.length === 0 ? (
              <tr>
                <td colSpan="7" className="px-4 py-6 text-center text-gray-500">
                  {busqueda
                    ? `Ningún cliente coincide con "${busqueda}".`
                    : 'No hay clientes activos con servicios cargados.'}
                </td>
              </tr>
            ) : (
              filtradas.map((f) => (
                <tr key={f.id} className="hover:bg-gray-50">
                  <td className="px-4 py-3">
                    <div className="text-sm font-medium text-gray-900">{f.nombre}</div>
                    <div className="text-xs text-gray-500">{f.email || 'Sin email'}</div>
                  </td>
                  <td className="px-4 py-3 text-xs whitespace-nowrap">
                    {f.facturaMes ? (
                      <>
                        <span className="px-2 py-1 rounded-full bg-green-100 text-green-800 font-medium">
                          Facturada {formatFecha(f.facturaMes.fecha)}
                        </span>
                        <div className="mt-1 text-gray-500">
                          {f.facturaMes.origen} · {formatMonto(Number(f.facturaMes.total) || 0)}
                          {f.facturaMes.pagada && <span className="ml-1 text-green-700">· Pagada</span>}
                        </div>
                        {f.facturaMes.whatsapp && ESTADO_WHATSAPP[f.facturaMes.whatsapp] && (
                          <div className={ESTADO_WHATSAPP[f.facturaMes.whatsapp].clase}>
                            {ESTADO_WHATSAPP[f.facturaMes.whatsapp].texto}
                          </div>
                        )}
                      </>
                    ) : (
                      <span className="px-2 py-1 rounded-full bg-gray-100 text-gray-600">Pendiente</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-sm text-gray-700">
                    {f.servicios.map((s, i) => (
                      <div key={s._id || i}>
                        {s.producto || 'Servicio'} — {formatMonto(Number(s.price) || 0)}
                        <span className="ml-1 text-xs text-gray-500 capitalize">({s.ciclo})</span>
                      </div>
                    ))}
                  </td>
                  <td className="px-4 py-3 text-xs text-gray-700 whitespace-nowrap">
                    <div>
                      <FontAwesomeIcon icon={faEnvelope} className="mr-1 text-indigo-500" />
                      Factura {formatFecha(fechaEnvio)}
                    </div>
                    {seguimientos.map((s) => (
                      <div key={s.id} className="text-gray-500">
                        <FontAwesomeIcon icon={faClock} className="mr-1 text-amber-500" />
                        Seguimiento {formatFecha(sumarDias(fechaEnvio, s.dias))}
                      </div>
                    ))}
                  </td>
                  <td className="px-4 py-3 text-sm text-right font-medium text-gray-900">{formatMonto(f.total)}</td>
                  <td className="px-4 py-3 text-sm">
                    {!f.email ? (
                      <span className="px-2 py-1 rounded-full bg-red-100 text-red-700 text-xs">Falta email</span>
                    ) : f.tieneCicloNoMensual ? (
                      <span className="px-2 py-1 rounded-full bg-yellow-100 text-yellow-800 text-xs">Revisar ciclo</span>
                    ) : (
                      <span className="px-2 py-1 rounded-full bg-blue-100 text-blue-700 text-xs">Programada</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    <button
                      onClick={() => setPreview(f)}
                      className="inline-flex items-center px-3 py-1 mr-2 text-sm text-indigo-600 border border-indigo-200 rounded hover:bg-indigo-50"
                    >
                      <FontAwesomeIcon icon={faEye} className="mr-1" />
                      Mensajes
                    </button>
                    <button
                      onClick={() => irAEditar(f.id)}
                      className="inline-flex items-center px-3 py-1 text-sm text-gray-700 border border-gray-300 rounded hover:bg-gray-100"
                    >
                      <FontAwesomeIcon icon={faPen} className="mr-1" />
                      Editar
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {preview && (
        <ModalMensajes
          factura={preview}
          secuencia={secuencia}
          fechaEnvio={fechaEnvio}
          onClose={() => setPreview(null)}
        />
      )}
    </div>
  );
};

export default FacturasProgramadas;
