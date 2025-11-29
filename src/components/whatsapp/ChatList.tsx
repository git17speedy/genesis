import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";
import { formatDistanceToNow } from "date-fns";
import { ptBR } from "date-fns/locale";

interface Chat {
  clientNumber: string;
  clientName: string | null;
  lastMessage: string;
  lastMessageTime: string;
  unreadCount: number;
}

interface ChatListProps {
  selectedClient: string | null;
  onSelectClient: (clientNumber: string) => void;
}

const ChatList = ({ selectedClient, onSelectClient }: ChatListProps) => {
  const { profile } = useAuth();
  const [chats, setChats] = useState<Chat[]>([]);

  useEffect(() => {
    if (!profile?.store_id) return;

    const fetchChats = async () => {
      const { data, error } = await supabase
        .from("whatsapp_messages")
        .select("*")
        .eq("store_id", profile.store_id)
        .order("created_at", { ascending: false });

      if (error) {
        console.error("Error fetching chats:", error);
        return;
      }

      // Agrupar mensagens por cliente
      const groupedChats = data.reduce((acc: Record<string, Chat>, msg) => {
        if (!acc[msg.client_number]) {
          acc[msg.client_number] = {
            clientNumber: msg.client_number,
            clientName: msg.client_name,
            lastMessage: msg.message,
            lastMessageTime: msg.created_at,
            unreadCount: msg.sender === "client" && !msg.read ? 1 : 0,
          };
        } else if (msg.sender === "client" && !msg.read) {
          acc[msg.client_number].unreadCount++;
        }
        return acc;
      }, {});

      const chatsList = Object.values(groupedChats);

      // Buscar nomes dos clientes da tabela customers
      const phoneNumbers = chatsList.map(chat => chat.clientNumber);
      if (phoneNumbers.length > 0) {
        const { data: customersData } = await supabase
          .from("customers")
          .select("phone, name")
          .eq("store_id", profile.store_id)
          .in("phone", phoneNumbers);

        if (customersData) {
          // Criar um map de telefone -> nome
          const phoneNameMap = customersData.reduce((acc: Record<string, string>, customer) => {
            acc[customer.phone] = customer.name;
            return acc;
          }, {});

          // Atualizar os nomes dos chats
          chatsList.forEach(chat => {
            if (phoneNameMap[chat.clientNumber]) {
              chat.clientName = phoneNameMap[chat.clientNumber];
            }
          });
        }
      }

      setChats(chatsList);
    };

    fetchChats();

    // Realtime subscription
    const channel = supabase
      .channel("whatsapp_messages_changes")
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "whatsapp_messages",
          filter: `store_id=eq.${profile.store_id}`,
        },
        () => {
          fetchChats();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [profile?.store_id]);

  return (
    <div className="flex-1 overflow-y-auto">
      {chats.map((chat) => (
        <div
          key={chat.clientNumber}
          onClick={() => onSelectClient(chat.clientNumber)}
          className={cn(
            "p-4 border-b border-border cursor-pointer hover:bg-accent/50 transition-colors",
            selectedClient === chat.clientNumber && "bg-accent"
          )}
        >
          <div className="flex items-start gap-3">
            <Avatar>
              <AvatarFallback>
                {chat.clientName?.charAt(0) || chat.clientNumber.charAt(0)}
              </AvatarFallback>
            </Avatar>
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between mb-1">
                <h3 className="font-semibold text-sm truncate">
                  {chat.clientName || chat.clientNumber}
                </h3>
                <span className="text-xs text-muted-foreground">
                  {formatDistanceToNow(new Date(chat.lastMessageTime), {
                    locale: ptBR,
                    addSuffix: true,
                  })}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <p className="text-sm text-muted-foreground truncate">
                  {chat.lastMessage}
                </p>
                {chat.unreadCount > 0 && (
                  <span className="bg-primary text-primary-foreground text-xs rounded-full px-2 py-0.5 min-w-[1.25rem] text-center">
                    {chat.unreadCount}
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
};

export default ChatList;
