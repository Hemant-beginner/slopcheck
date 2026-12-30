defmodule HexApp.MixProject do
  defp deps do
    [
      {:plug, "~> 1.15"},
      {:phoenix, "~> 1.7", only: :test}
    ]
  end
end
