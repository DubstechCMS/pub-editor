/* -*- Mode: C++; tab-width: 2; indent-tabs-mode: nil; c-basic-offset: 2 -*- */
/*
 * This file is part of the libmspub project.
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */

#ifndef INCLUDED_TABLEINFO_H
#define INCLUDED_TABLEINFO_H

#include <vector>

namespace libmspub
{

struct CellInfo
{
  CellInfo()
    : m_startRow()
    , m_endRow()
    , m_startColumn()
    , m_endColumn()
  {
  }

  unsigned m_startRow;
  unsigned m_endRow;
  unsigned m_startColumn;
  unsigned m_endColumn;
};

// A border line of a table (Publisher 2003 and later). It is stored as an
// OfficeArt shape without client data whose client anchor names the table.
// A horizontal line lies on row boundary m_startRow (== m_endRow) and spans
// column boundaries m_startColumn..m_endColumn; a vertical line lies on
// column boundary m_startColumn (== m_endColumn) and spans row boundaries
// m_startRow..m_endRow. Boundaries count from 0 (top/left edge).
struct TableBorderLine
{
  TableBorderLine()
    : m_horizontal(true)
    , m_startRow(0)
    , m_endRow(0)
    , m_startColumn(0)
    , m_endColumn(0)
    , m_color(0)
    , m_widthInEmu(0)
  {
  }

  bool m_horizontal;
  unsigned m_startRow;
  unsigned m_endRow;
  unsigned m_startColumn;
  unsigned m_endColumn;
  unsigned m_color; // OfficeArt color (may refer to the scheme)
  unsigned m_widthInEmu;
};

struct TableInfo
{
  std::vector<unsigned> m_rowHeightsInEmu;
  std::vector<unsigned> m_columnWidthsInEmu;
  unsigned m_numRows;
  unsigned m_numColumns;
  std::vector<CellInfo> m_cells;
  TableInfo(unsigned numRows, unsigned numColumns) : m_rowHeightsInEmu(),
    m_columnWidthsInEmu(), m_numRows(numRows), m_numColumns(numColumns),
    m_cells()
  {
  }
};
} // namespace libmspub

#endif /* INCLUDED_TABLEINFO_H */
/* vim:set shiftwidth=2 softtabstop=2 expandtab: */
