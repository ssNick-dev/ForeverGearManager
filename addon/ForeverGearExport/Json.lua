-- Minimal JSON encoder. Tables made with ns.array() are always arrays,
-- every other table is an object.
local _, ns = ...

local ARRAY = {}

function ns.array(t)
  return setmetatable(t or {}, ARRAY)
end

local escapes = {
  ['"'] = '\\"', ["\\"] = "\\\\", ["\b"] = "\\b", ["\f"] = "\\f",
  ["\n"] = "\\n", ["\r"] = "\\r", ["\t"] = "\\t",
}

local function escapeChar(c)
  return escapes[c] or string.format("\\u%04x", string.byte(c))
end

local function encodeString(s)
  return '"' .. s:gsub('[%c"\\]', escapeChar) .. '"'
end

local encode

local function encodeTable(t, out)
  if getmetatable(t) == ARRAY then
    out[#out + 1] = "["
    for i = 1, #t do
      if i > 1 then out[#out + 1] = "," end
      encode(t[i], out)
    end
    out[#out + 1] = "]"
    return
  end
  local keys = {}
  for k in pairs(t) do
    keys[#keys + 1] = tostring(k)
  end
  table.sort(keys)
  out[#out + 1] = "{"
  local first = true
  for _, k in ipairs(keys) do
    local v = t[k]
    if v == nil then v = t[tonumber(k)] end
    if v ~= nil then
      if not first then out[#out + 1] = "," end
      first = false
      out[#out + 1] = encodeString(k)
      out[#out + 1] = ":"
      encode(v, out)
    end
  end
  out[#out + 1] = "}"
end

encode = function(v, out)
  local tv = type(v)
  if tv == "table" then
    encodeTable(v, out)
  elseif tv == "string" then
    out[#out + 1] = encodeString(v)
  elseif tv == "number" then
    if v ~= v or v == math.huge or v == -math.huge then
      out[#out + 1] = "null"
    elseif v == math.floor(v) then
      out[#out + 1] = string.format("%d", v)
    else
      out[#out + 1] = string.format("%.4f", v)
    end
  elseif tv == "boolean" then
    out[#out + 1] = v and "true" or "false"
  else
    out[#out + 1] = "null"
  end
end

function ns.toJson(v)
  local out = {}
  encode(v, out)
  return table.concat(out)
end
