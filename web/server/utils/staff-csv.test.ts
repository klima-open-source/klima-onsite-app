import { describe, expect, it } from 'vitest'
import { headerKey, parseStaffCsv, StaffColumn } from './staff-csv'

// The staff list the owner loads from a spreadsheet saved as CSV: which header is which column, whatever its case, its
// accents or its separator, and a row's place — never what is in it. Only invented people are used here.

describe('headerKey', () => {
  it.each([
    ['Nombre', StaffColumn.NAME],
    ['  NOMBRE COMPLETO ', StaffColumn.NAME],
    ['Empresa', StaffColumn.COMPANY],
    ['Contratista', StaffColumn.COMPANY],
    ['Cédula', StaffColumn.CEDULA],
    ['CEDULA', StaffColumn.CEDULA],
    ['cédula de ciudadanía', StaffColumn.CEDULA],
    ['Número de documento', StaffColumn.CEDULA],
    ['Cargo', StaffColumn.JOB_TITLE],
    ['Job title', StaffColumn.JOB_TITLE],
    ['Ubicación', StaffColumn.LOCATION],
    ['UBICACION', StaffColumn.LOCATION],
    ['Código de obra', StaffColumn.PROJECT_CODE],
    ['Obra', StaffColumn.PROJECT_CODE],
    ['Correo', StaffColumn.EMAIL],
    ['E-mail', StaffColumn.EMAIL],
    ['Correo electrónico', StaffColumn.EMAIL],
  ])('reads «%s» as %s', (header, column) => {
    expect(headerKey(header)).toBe(column)
  })

  it('knows no column for what is not one', () => {
    expect(headerKey('Teléfono')).toBeNull()
    expect(headerKey('')).toBeNull()
  })
})

describe('parseStaffCsv', () => {
  it('reads comma or semicolon (the spreadsheet in Spanish), quotes, a BOM and any line break', () => {
    const comma = parseStaffCsv(
      '﻿Nombre,Empresa,Cédula,Cargo\r\n"Persona Prueba Uno","Empresa, Falsa",1000000001,Almacenista\n',
    )
    expect(comma.problem).toBeNull()
    expect(comma.rows).toEqual([
      { number: 1, name: 'Persona Prueba Uno', company: 'Empresa, Falsa', cedula: '1000000001', jobTitle: 'Almacenista', projectCode: '', email: '', location: '' },
    ])

    const semicolon = parseStaffCsv('Nombre;Empresa;Cédula;Cargo;Ubicación;Código de obra;Correo\nPersona Prueba Dos;Empresa Falsa;1.000.000.002;Residente;Zona Falsa;SOLE;dos@prueba.test')
    expect(semicolon.rows[0]).toMatchObject({
      cedula: '1.000.000.002',
      location: 'Zona Falsa',
      projectCode: 'SOLE',
      email: 'dos@prueba.test',
    })
  })

  it('matches the headers whatever their order, and ignores columns it does not know', () => {
    const { rows, problem } = parseStaffCsv('Teléfono,CARGO,cédula,Empresa,nombre\n300,Almacenista,1000000003,Empresa Falsa,Persona Prueba Tres')

    expect(problem).toBeNull()
    expect(rows).toEqual([
      expect.objectContaining({ name: 'Persona Prueba Tres', company: 'Empresa Falsa', cedula: '1000000003', jobTitle: 'Almacenista' }),
    ])
  })

  it('numbers the rows from 1 after the header, skipping blank lines and a doubled quote is a quote', () => {
    const { rows } = parseStaffCsv('Nombre,Empresa,Cédula,Cargo\n\n"Persona ""Prueba""",Empresa Falsa,1000000004,Almacenista\n,,,\nOtra Prueba,,abc,Residente')

    expect(rows.map((row) => row.number)).toEqual([1, 2])
    expect(rows[0]?.name).toBe('Persona "Prueba"')
    expect(rows[1]).toMatchObject({ name: 'Otra Prueba', company: '', cedula: 'abc' })
  })

  it('says which required column is missing, naming no row', () => {
    expect(parseStaffCsv('Nombre,Empresa,Cargo\nA,B,C').problem).toEqual({ missing: [StaffColumn.CEDULA] })
    expect(parseStaffCsv('Nombre,Empresa,Cédula\nA,B,C').problem).toEqual({ missing: [StaffColumn.JOB_TITLE] })
    expect(parseStaffCsv('').problem).toEqual({ missing: [StaffColumn.NAME, StaffColumn.COMPANY, StaffColumn.CEDULA, StaffColumn.JOB_TITLE] })
  })

  it('a quoted cell keeps its line break and its separator', () => {
    const { rows } = parseStaffCsv('Nombre,Empresa,Cédula,Cargo\n"Persona\nPrueba","Empresa; Falsa",1000000006,Almacenista')
    expect(rows[0]).toMatchObject({ name: 'Persona\nPrueba', company: 'Empresa; Falsa' })
  })
})
