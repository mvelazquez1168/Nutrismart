import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { PacienteModal } from '../src/components/PacienteModal'
import { LaboratorioModal } from '../src/components/LaboratorioModal'
import { FormFarmacologia } from '../src/components/eval/FormFarmacologia'
import { TablaDietetica } from '../src/components/eval/TablaDietetica'
import '../src/index.css'

/**
 * Los tres formularios que se reportaron traslapados en el iPad.
 *
 * Los dos modales **no** se montan a la vez: cada uno se lleva la pantalla
 * entera y el segundo taparía al primero. El arnés los pide de uno en uno
 * por la interrogación de la dirección (`?caso=paciente`), que es lo que
 * permite además medirlos sin que uno ensucie las medidas del otro.
 *
 * La medicación no es modal, así que va suelta en la página.
 */
const caso = new URLSearchParams(location.search).get('caso') ?? 'paciente'

const PACIENTE_ID = '00000000-0000-0000-0000-000000000001'

function Arnes() {
  if (caso === 'laboratorio') {
    return (
      <LaboratorioModal
        abierto
        pacienteId={PACIENTE_ID}
        sexoPaciente="femenino"
        onCerrar={() => {}}
        onGuardado={() => {}}
      />
    )
  }

  if (caso === 'medicacion') {
    return (
      <div data-arnes="medicacion" className="p-4">
        <FormFarmacologia pacienteId={PACIENTE_ID} bloqueada={false} />
      </div>
    )
  }

  /*
   * La tabla dietética no estaba en el reporte, y entra igual: su columna
   * «Hora» es un `input[type=time]` dentro de 96 px, y ahí el defecto SÍ se
   * reproduce en este WebKit —el campo recorta su propio valor y con `06:30`
   * guardado se lee «06:3»—. Es la misma familia que los traslapes del iPad,
   * y es el único de los cuatro casos que falla de verdad aquí.
   */
  if (caso === 'dietetico') {
    return (
      <div data-arnes="dietetico" className="p-4">
        <TablaDietetica
          pacienteId={PACIENTE_ID}
          consultaId="00000000-0000-0000-0000-0000000000c1"
          tipo="consumo_usual"
        />
      </div>
    )
  }

  /*
   * El paciente que ya existe, con alergias GUARDADAS ANTES de la regla.
   *
   * «Penicilina en jarabe» es una frase de tres palabras, y tiene que
   * seguir viéndose entera: el encargo dice que los datos ya guardados no
   * se tocan. La regla nueva solo manda al AÑADIR.
   */
  if (caso === 'reabierto') {
    const guardado = {
      id: PACIENTE_ID,
      numeroExpediente: 42,
      nombre: 'María José Núñez',
      edad: 38,
      fechaNacimiento: '1988-04-12',
      sexoBiologico: 'femenino' as const,
      documento: { tipo: 'cedula' as const, numero: '1-1111-1111' },
      telefono: null,
      correo: null,
      tieneCuenta: false,
      estado: 'activo' as const,
      estadoClinico: 'normal' as const,
      motivoConsulta: null,
      notaProfesional: null,
      diagnosticos: [{ descripcion: 'Diabetes tipo 2' }],
      alergias: [
        { descripcion: 'Ajo' },
        { descripcion: 'Cebolla' },
        { descripcion: 'Gluten' },
        { descripcion: 'Picante' },
        { descripcion: 'Pimienta' },
        { descripcion: 'Penicilina en jarabe' },
      ],
      nutricionista: null,
      baja: null,
    }
    return (
      <PacienteModal abierto paciente={guardado} onCerrar={() => {}} onGuardado={() => {}} />
    )
  }

  return <PacienteModal abierto paciente={null} onCerrar={() => {}} onGuardado={() => {}} />
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Arnes />
  </StrictMode>,
)
