{ ... }:
{
  programs.mise = {
    enable = true;
    globalConfig = {
      tools = {
        node = "22";
        terraform = "latest";
        dart = "3.12.2";
      };
    };
  };
}
