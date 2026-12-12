'use strict'

module.exports = ({ candidatesKey }, { createPaint }) => {
  const { toHex, shadow, controlFill, labelColor, settledStyle } = createPaint()

  const outline = style => {
    if (style.outlineStyle === 'none' || style.outlineStyle === 'auto') return null
    const color = toHex(style.outlineColor)
    return color ? `${parseFloat(style.outlineWidth)}px ${style.outlineStyle} ${color}` : null
  }

  const hasBorder = style => style.borderTopStyle !== 'none' && parseFloat(style.borderTopWidth) > 0

  const read = element => {
    const style = settledStyle(element)
    return {
      background: controlFill(element, style, element.getBoundingClientRect()),
      color: labelColor(element, style),
      borderColor: hasBorder(style) ? toHex(style.borderTopColor) : null,
      decoration: style.textDecorationLine,
      outline: outline(style),
      shadow: shadow(style.boxShadow)
    }
  }

  return (globalThis[candidatesKey] ?? []).map(read)
}
